"""Production count-domain feedback and actual controller worker; no I2C/GPIO/COM."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from test_motion_worker import FIRMWARE, STUBS


class YawFeedbackTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cc = os.environ.get("CC") or shutil.which("cc") or shutil.which("gcc") or shutil.which("clang") or shutil.which("tcc")
        if not cc:
            raise RuntimeError("Set CC to a native C compiler.")
        cls.temp = tempfile.TemporaryDirectory(prefix="character-dock-feedback-tests-")
        cls.addClassCleanup(cls.temp.cleanup)
        build = Path(cls.temp.name)
        for name, content in STUBS.items():
            path = build / "stubs" / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding="utf-8")
        includes = [build / "stubs", FIRMWARE / "components/motion_controller",
                    *[FIRMWARE / f"components/{c}/include" for c in
                      ["motion_controller", "protocol", "stepper_executor", "yaw_feedback", "yaw_observer"]]]
        cls.executables = {}
        for kind, casefile in [("helper", "yaw_feedback_cases.c"), ("worker", "closed_loop_worker_cases.c")]:
            exe = build / (kind + (".exe" if os.name == "nt" else ""))
            sources = [FIRMWARE / "components/yaw_feedback/yaw_feedback.c", Path(__file__).with_name(casefile)]
            if kind == "worker":
                sources += [FIRMWARE / "components/motion_controller/motion_transaction.c",
                            FIRMWARE / "components/stepper_executor/stepper_profile.c"]
            subprocess.run([cc, "-std=c11", "-Wall", "-Wextra",
                            *json.loads(os.environ.get("HOST_CFLAGS_JSON", "[]")),
                            *[f"-I{p}" for p in includes], *map(str, sources), "-o", str(exe),
                            *json.loads(os.environ.get("HOST_LDFLAGS_JSON", "[]" if os.name == "nt" else '["-lm"]'))], check=True)
            cls.executables[kind] = exe

    def case(self, kind, name):
        run = subprocess.run([str(self.executables[kind]), name], capture_output=True, text=True, timeout=10)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(run.stdout.strip(), "OK")


def register(kind, names):
    for name in names:
        def test(self, scenario=name):
            self.case(kind, scenario)
        setattr(YawFeedbackTests, f"test_{kind}_{name}", test)


register("helper", ["barrier", "repeat", "wrap", "stale", "future", "continuity", "magnet", "timeout",
                    "span", "zero", "conversion", "budget", "retries", "improvement", "hunting", "band", "minimum"])
register("worker", ["first_zero", "first_45", "correction", "no_improvement", "budget", "zero_verify", "zero_drift",
                    "preflight", "unavailable", "continuity", "magnet", "stable_timeout", "reference_failed",
                    "stop_reference", "stop_ready", "stop_primary", "stop_verify", "stop_correction", "stop_reverify",
                    "timeout_verify", "timeout_correction", "hard_fault", "ack_fail", "next_motion", "old_burst", "band",
                    "stop_zero_verify", "stop_zero_drift", "first_zero_drift", "stop_wins_verify_timeout", "timeout_wins_verify_stop"])
register("worker", ["race_completion", "race_completion_equal", "race_completion_before", "race_primary",
                    "race_correction1", "race_correction2", "race_reference"])
for prefix in ["boundary", "before"]:
    register("worker", [f"{prefix}_{action}" for action in
                        ["arm", "reference", "feedback", "primary", "correction", "verify", "complete",
                         "phase", "feedback_failure"]])

if __name__ == "__main__":
    unittest.main()
