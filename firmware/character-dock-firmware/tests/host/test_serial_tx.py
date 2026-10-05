"""Exercise actual serial TX with a real host mutex and two concurrent protocol writers."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from test_input_validation import STUBS, FIRMWARE


class SerialTxTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cc = os.environ.get("CC") or shutil.which("cc") or shutil.which("gcc") or shutil.which("clang") or shutil.which("tcc")
        if not cc or not os.environ.get("IDF_PATH"):
            raise RuntimeError("Set CC and IDF_PATH.")
        cls.temp = tempfile.TemporaryDirectory(prefix="character-dock-tx-tests-")
        cls.addClassCleanup(cls.temp.cleanup)
        build = Path(cls.temp.name)
        for name, content in STUBS.items():
            if name == "esp_log.h":
                content += "\n#include <stdio.h>\nint host_vsnprintf(char *, size_t, const char *, va_list);\n#define vsnprintf host_vsnprintf\n"
            path = build / "stubs" / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding="utf-8")
        cjson = Path(os.environ["IDF_PATH"]) / "components/json/cJSON"
        includes = [build / "stubs", cjson, FIRMWARE / "components/protocol/include", FIRMWARE / "components/serial_transport/include"]
        sources = [FIRMWARE / "components/protocol/protocol.c", FIRMWARE / "components/protocol/json_lexical.c",
                   FIRMWARE / "components/serial_transport/serial_transport.c", cjson / "cJSON.c",
                   Path(__file__).with_name("serial_tx_cases.c")]
        objects = []
        for index, source in enumerate(sources):
            obj = build / f"source_{index}.obj"
            subprocess.run([cc, "-std=c11", "-Wall", "-Wextra", "-DCJSON_HIDE_SYMBOLS",
                            *json.loads(os.environ.get("HOST_CFLAGS_JSON", "[]")),
                            *[f"-I{path}" for path in includes], "-c", str(source), "-o", str(obj)], check=True)
            objects.append(str(obj))
        cls.exe = build / ("tx.exe" if os.name == "nt" else "tx")
        subprocess.run([cc, *objects, "-o", str(cls.exe),
                        *json.loads(os.environ.get("HOST_LDFLAGS_JSON", "[]" if os.name == "nt" else '["-lm", "-pthread"]'))], check=True)

    def test_two_protocol_writers_never_byte_interleave(self):
        result = subprocess.run([str(self.exe), "threads"], capture_output=True, text=True, check=True, timeout=30)
        frames = [json.loads(line) for line in result.stdout.splitlines()]
        self.assertEqual(len(frames), 120)
        self.assertEqual({kind: sum(f["type"] == kind for f in frames) for kind in ["motion_result", "pong", "error", "ack"]},
                         {"motion_result": 60, "pong": 20, "error": 20, "ack": 20})
        self.assertEqual([f["seq"] for f in frames if f["type"] == "motion_result"], list(range(60)))
        self.assertTrue(all(len(line.encode("utf-8")) <= 512 for line in result.stdout.splitlines()))

    def test_tx_body_limit_and_single_lf(self):
        result = subprocess.run([str(self.exe), "limits"], capture_output=True, text=True, check=True)
        self.assertEqual(result.stdout.strip(), "OK")

    def test_protocol_and_installed_runtime_log_sink_never_interleave(self):
        result = subprocess.run([str(self.exe), "logs"], capture_output=True, text=True, check=True, timeout=30)
        lines = result.stdout.splitlines()
        logs = [line for line in lines if line.startswith("LOG[")]
        frames = [json.loads(line) for line in lines if not line.startswith("LOG[")]
        self.assertEqual(len(logs), 400)
        self.assertTrue(all(line.endswith(" END") and "{" not in line for line in logs))
        self.assertEqual(len(frames), 400)
        self.assertEqual(sum(f["type"] == "motion_result" for f in frames), 200)
        self.assertTrue(all(len(line.encode("utf-8")) <= 512 for line in lines if not line.startswith("LOG[")))


if __name__ == "__main__": unittest.main()
