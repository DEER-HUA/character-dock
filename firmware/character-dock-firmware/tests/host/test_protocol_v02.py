"""V0.2 integration: actual parser, transaction, worker and frame TX; no RMT hardware."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

from test_input_validation import STUBS as TRANSPORT_STUBS
from test_motion_worker import STUBS as WORKER_STUBS

FIRMWARE = Path(__file__).resolve().parents[2]


class ProtocolV02Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cc = os.environ.get("CC") or shutil.which("cc") or shutil.which("gcc") or shutil.which("clang") or shutil.which("tcc")
        if not cc or not os.environ.get("IDF_PATH"):
            raise RuntimeError("Set CC to a native compiler and IDF_PATH to ESP-IDF.")
        cls.temp = tempfile.TemporaryDirectory(prefix="character-dock-v02-tests-")
        cls.addClassCleanup(cls.temp.cleanup)
        build = Path(cls.temp.name)
        stubs = {**TRANSPORT_STUBS, **WORKER_STUBS}
        stubs["esp_log.h"] += "\n#include <stdlib.h>\n#include \"esp_err.h\"\n#define ESP_ERROR_CHECK(err) do { if ((err) != 0) abort(); } while (0)\n"
        for name, content in stubs.items():
            path = build / "stubs" / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding="utf-8")
        cjson = Path(os.environ["IDF_PATH"]) / "components/json/cJSON"
        includes = [build / "stubs", cjson, FIRMWARE / "components/motion_controller",
                    *[FIRMWARE / f"components/{name}/include" for name in ["protocol", "serial_transport", "motion_controller", "stepper_executor", "yaw_feedback", "yaw_observer"]]]
        sources = [FIRMWARE / "components/protocol/protocol.c", FIRMWARE / "components/protocol/json_lexical.c",
                   FIRMWARE / "components/serial_transport/serial_transport.c",
                   FIRMWARE / "components/motion_controller/motion_transaction.c", cjson / "cJSON.c",
                   FIRMWARE / "components/yaw_feedback/yaw_feedback.c",
                   FIRMWARE / "components/stepper_executor/stepper_profile.c",
                   Path(__file__).with_name("protocol_v02_cases.c")]
        objects = []
        for index, source in enumerate(sources):
            obj = build / f"source_{index}.obj"
            subprocess.run([cc, "-std=c11", "-Wall", "-Wextra", "-DCJSON_HIDE_SYMBOLS",
                            *json.loads(os.environ.get("HOST_CFLAGS_JSON", "[]")),
                            *[f"-I{path}" for path in includes], "-c", str(source), "-o", str(obj)], check=True)
            objects.append(str(obj))
        cls.exe = build / ("v02.exe" if os.name == "nt" else "v02")
        subprocess.run([cc, *objects, "-o", str(cls.exe),
                        *json.loads(os.environ.get("HOST_LDFLAGS_JSON", "[]" if os.name == "nt" else '["-lm"]'))], check=True)

    def case(self, name):
        result = subprocess.run([str(self.exe), name], capture_output=True, text=True, check=True, timeout=10)
        frames = []
        for line in result.stdout.splitlines():
            self.assertLessEqual(len(line.encode("utf-8")), 512)
            frame = json.loads(line)
            self.assertNotIn("generation", frame)
            expected = {
                "pong": {"type", "seq", "device", "fw_version", "protocol_version"},
                "error": {"type", "seq", "code", "message"},
                "ack": {"type", "seq", "request_type"},
                "motion_result": {"type", "seq", "motion_id", "outcome", "position_valid"},
            }[frame["type"]].copy()
            if frame["type"] == "ack" and frame["request_type"] == "motion": expected.add("motion_id")
            if frame["type"] == "motion_result":
                self.assertIn(frame["outcome"], ["completed", "stopped", "failed"])
                self.assertIsInstance(frame["position_valid"], bool)
                if frame["outcome"] == "failed":
                    expected.add("failure_code")
                    self.assertIn(frame["failure_code"], ["execution_timeout", "device_fault"])
            self.assertEqual(set(frame), expected)
            frames.append(frame)
        return frames

    def terminal(self, frames, outcome, valid, failure=None):
        results = [f for f in frames if f["type"] == "motion_result"]
        self.assertEqual(len(results), 1)
        result = results[0]
        self.assertEqual((result["seq"], result["motion_id"], result["outcome"], result["position_valid"]),
                         (10, "A", outcome, valid))
        self.assertEqual(result.get("failure_code"), failure)
        self.assertEqual(frames[0], {"type": "ack", "seq": 10, "request_type": "motion", "motion_id": "A"})

    def test_a_pong_capability(self):
        self.assertEqual(self.case("pong"), [{"type": "pong", "seq": 2147483647, "device": "character_dock",
                                            "fw_version": "0.1.0", "protocol_version": "0.2"}])

    def test_b_completed_exactly_once_after_cleanup(self):
        self.terminal(self.case("complete"), "completed", True)

    def test_c_busy_rejection_leaves_a_unchanged(self):
        frames = self.case("busy")
        self.assertEqual(frames[1]["code"], "busy")
        self.assertEqual(frames[1]["seq"], 11)
        self.terminal(frames, "completed", True)

    def test_d_position_unknown_rejected(self): self.assertEqual(self.case("unknown")[0]["code"], "position_unknown")
    def test_e_low_speed_rejected_before_start(self): self.assertEqual(self.case("low")[0]["code"], "unrepresentable_motion")
    def test_f_known_fault_rejected_before_ack(self): self.assertEqual(self.case("pre_fault")[0]["code"], "device_fault")

    def test_g_stop_ack_before_stopped_unknown(self):
        frames = self.case("stop")
        self.assertEqual(frames[1], {"type": "ack", "seq": 12, "request_type": "stop"})
        self.terminal(frames, "stopped", False)
        self.assertEqual(frames[-1]["code"], "position_unknown")

    def test_h_idle_stop_no_terminal(self):
        self.assertEqual(self.case("idle"), [{"type": "ack", "seq": 12, "request_type": "stop"}])

    def test_i_completion_commit_wins_late_stop(self): self.terminal(self.case("completion_wins"), "completed", True)
    def test_j_stop_binding_wins_observed_completion(self): self.terminal(self.case("stop_wins"), "stopped", False)
    def test_k_runtime_fault(self): self.terminal(self.case("runtime_fail"), "failed", False, "device_fault")
    def test_l_watchdog_cleanup(self): self.terminal(self.case("timeout"), "failed", False, "execution_timeout")
    def test_m_late_cleanup_and_notification_ignored(self): self.terminal(self.case("late"), "completed", True)

    def test_n_next_request_accepted_during_terminal_output(self):
        frames = self.case("ready")
        self.assertEqual([(f["seq"], f["motion_id"]) for f in frames if f["type"] == "motion_result"], [(10, "A"), (11, "B")])

    def test_zero_step_ack_then_completed(self): self.terminal(self.case("zero"), "completed", True)
    def test_first_stop_before_reference_invalidates_position(self): self.terminal(self.case("pending_stop"), "stopped", False)
    def test_failed_ack_never_executes(self): self.assertEqual(self.case("ack_fail"), [])
    def test_start_fault_after_ack(self): self.terminal(self.case("start_fail"), "failed", False, "device_fault")

    def test_first_zero_enables_settles_without_any_executor_start(self):
        self.terminal(self.case("first_zero"), "completed", True)

    def test_first_45_references_before_exact_400_pulses(self):
        self.terminal(self.case("first_45"), "completed", True)

    def test_referenced_zero_does_not_enable_or_settle_again(self):
        frames = self.case("repeat_zero")
        self.assertEqual([(f["seq"], f["outcome"], f["position_valid"]) for f in frames
                          if f["type"] == "motion_result"], [(10, "completed", True), (11, "completed", True)])

    def test_stop_during_settle_locks_unknown_and_rejects_zero_and_45(self):
        frames = self.case("settle_stop")
        self.terminal(frames, "stopped", False)
        self.assertEqual([f["code"] for f in frames if f["type"] == "error"],
                         ["position_unknown", "position_unknown"])

    def test_stop_wins_reference_commit_gate(self):
        self.terminal(self.case("reference_stop"), "stopped", False)

    def test_stop_after_reference_before_step_authorization_preserves_reference(self):
        self.terminal(self.case("referenced_stop"), "stopped", True)

    def test_stop_after_step_authorization_remains_conservative(self):
        self.terminal(self.case("authorized_stop"), "stopped", False)

    def test_timeout_during_settle_cannot_commit_reference(self):
        self.terminal(self.case("settle_timeout"), "failed", False, "execution_timeout")

    def test_stop_wins_settle_timeout_claim(self):
        self.terminal(self.case("settle_stop_timeout"), "stopped", False)

    def test_settle_timeout_claim_wins_late_stop(self):
        self.terminal(self.case("settle_timeout_before_stop"), "failed", False, "execution_timeout")

    def test_enable_failure_prevents_reference_and_step(self):
        self.terminal(self.case("enable_fail"), "failed", False, "device_fault")
    def test_stop_cleanup_failure_only_failed(self): self.terminal(self.case("cleanup_fail"), "failed", False, "device_fault")
    def test_watchdog_cleanup_failure_keeps_first_cause(self):
        self.terminal(self.case("timeout_cleanup_fail"), "failed", False, "execution_timeout")

    def test_max_result_identity_and_conditional_failure_schema(self):
        frames = self.case("max_result")
        self.assertEqual(len(frames), 1)
        self.assertEqual((frames[0]["seq"], len(frames[0]["motion_id"])), (2147483647, 32))

    def test_v01_validation_remains_preaccept(self):
        frames = self.case("validation")
        self.assertEqual([f["code"] for f in frames], ["invalid_field", "out_of_range", "out_of_range", "missing_field",
                         "invalid_field", "invalid_field", "unsupported_axis", "out_of_range", "invalid_field", "invalid_json"])
        self.assertTrue(all(f["type"] == "error" for f in frames))

    def test_duration_budget_does_not_override_waveform_or_watchdog(self):
        self.terminal(self.case("duration"), "completed", True)

    def test_late_pulse_completion_cannot_bypass_feedback_deadline(self):
        self.terminal(self.case("late_complete"), "failed", False, "execution_timeout")

    def test_stop_between_terminal_poll_and_timeout_claim(self):
        frames = self.case("stop_before_timeout")
        self.assertEqual(frames[1], {"type": "ack", "seq": 12, "request_type": "stop"})
        self.terminal(frames, "stopped", False)
        self.assertEqual(frames[-1]["code"], "position_unknown")

    def test_timeout_commit_wins_late_stop(self):
        frames = self.case("timeout_before_stop")
        self.assertEqual(frames[1], {"type": "ack", "seq": 12, "request_type": "stop"})
        self.terminal(frames, "failed", False, "execution_timeout")

    def test_deadline_pulse_done_without_verify_times_out_despite_late_stop(self):
        frames = self.case("deadline_complete_stop")
        self.terminal(frames, "failed", False, "execution_timeout")
        # Pulse completion is not closed-loop completion; timeout already owns cleanup.
        self.assertEqual(frames[1], {"type": "ack", "seq": 12, "request_type": "stop"})

    def test_deadline_stop_preserves_en_without_fault_isolation(self):
        # The production worker fixture asserts EN unchanged and zero isolation calls at TX.
        self.terminal(self.case("stop_before_timeout"), "stopped", False)

    def test_deadline_arbitration_emits_exactly_one_terminal(self):
        for case, outcome, valid, failure in [
            ("stop_before_timeout", "stopped", False, None),
            ("timeout_before_stop", "failed", False, "execution_timeout"),
            ("deadline_complete_stop", "failed", False, "execution_timeout"),
        ]:
            with self.subTest(case=case):
                self.terminal(self.case(case), outcome, valid, failure)

    def test_deadline_stop_ack_failure_keeps_cancellation(self):
        self.terminal(self.case("stop_before_timeout_ack_fail"), "stopped", False)

    def test_late_hardware_fault_wins_deadline(self):
        frames = self.case("late_fault")
        self.terminal(frames, "failed", False, "device_fault")
        self.assertEqual(frames[-1]["code"], "device_fault")

    def test_no_terminal_until_en_isolation_succeeds(self):
        frames = self.case("isolation_retry")
        self.terminal(frames, "failed", False, "device_fault")
        self.assertEqual(frames[-1]["code"], "device_fault")

    def test_positive_short_ack_never_executes(self): self.assertEqual(self.case("short_ack"), [])

    def test_stop_ack_tx_failure_does_not_undo_cancellation(self):
        self.terminal(self.case("stop_ack_fail"), "stopped", False)

    def test_result_tx_failure_releases_without_replay(self):
        frames = self.case("result_fail")
        self.assertEqual([f["seq"] for f in frames if f["type"] == "ack"], [10, 11])
        self.assertEqual([(f["seq"], f["outcome"]) for f in frames if f["type"] == "motion_result"], [(11, "completed")])


if __name__ == "__main__": unittest.main()
