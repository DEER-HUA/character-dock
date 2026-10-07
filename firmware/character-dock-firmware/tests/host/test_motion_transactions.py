"""Deterministic race interleavings against the firmware transaction state logic."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


FIRMWARE = Path(__file__).resolve().parents[2]


class MotionTransactionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cc = os.environ.get("CC") or shutil.which("cc") or shutil.which("gcc") or shutil.which("clang") or shutil.which("tcc")
        if not cc:
            raise RuntimeError("Set CC to a native host C compiler (not the Xtensa compiler).")
        cls.temp = tempfile.TemporaryDirectory(prefix="character-dock-transaction-tests-")
        cls.addClassCleanup(cls.temp.cleanup)
        cls.exe = Path(cls.temp.name) / ("transactions.exe" if os.name == "nt" else "transactions")
        component = FIRMWARE / "components/motion_controller"
        subprocess.run([cc, "-std=c11", "-Wall", "-Wextra",
                        *json.loads(os.environ.get("HOST_CFLAGS_JSON", "[]")),
                        f"-I{component}", str(component / "motion_transaction.c"),
                        str(Path(__file__).with_name("motion_transaction_cases.c")),
                        "-o", str(cls.exe),
                        *json.loads(os.environ.get("HOST_LDFLAGS_JSON", "[]"))], check=True)

    def case(self, name):
        result = subprocess.run([str(self.exe), name], capture_output=True, text=True, check=True)
        self.assertEqual(result.stdout.strip(), "OK")

    def test_a_active_stop_cleanup_idle(self):
        self.case("stop_active")

    def test_b_late_stop_cleanup_cannot_cancel_new_motion(self):
        self.case("late_stop_cleanup")

    def test_c_late_completion_cannot_overwrite_new_motion(self):
        self.case("late_completion")

    def test_d_old_generation_signals_are_ignored(self):
        self.case("stale_signal")

    def test_idle_stop_cannot_attach_to_next_motion(self):
        self.case("idle_stop")

    def test_stop_before_output_preserves_session_position(self):
        self.case("stop_before_start")

    def test_stop_binding_wins_later_confirmed_completion(self):
        self.case("completion_with_stop")

    def test_cleanup_ownership_and_fault(self):
        self.case("cleanup_and_fault")

    def test_generation_never_wraps_or_reuses_identity(self):
        self.case("generation_exhaustion")

    def test_stop_binding_blocks_timeout_before_and_after_ack(self):
        self.case("stop_wins_timeout")

    def test_timeout_commit_blocks_stop_and_nonfault_terminal(self):
        self.case("timeout_wins_stop")

    def test_timeout_rejects_unacked_stale_and_other_cleanup_owner(self):
        self.case("timeout_guards")

    def test_reference_commit_requires_ack_and_live_uncancelled_owner(self):
        self.case("reference_ownership")

    def test_timeout_cleanup_forbids_reference_and_step_authorization(self):
        self.case("reference_timeout")


if __name__ == "__main__":
    unittest.main()
