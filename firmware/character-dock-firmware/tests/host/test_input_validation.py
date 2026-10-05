"""Compile the production transport/protocol/lexer with UART shims; no hardware.

Run: python -m unittest discover -s tests/host -v
IDF_PATH selects the installed, unmodified cJSON source. CC selects a host compiler.
Optional HOST_CFLAGS_JSON / HOST_LDFLAGS_JSON supply additional compiler/linker flags.
"""

import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


FIRMWARE = Path(__file__).resolve().parents[2]
PING = b'{"type":"ping","seq":1}'
STOP = b'{"type":"stop","seq":12}'
MOTION = b'{"type":"motion","seq":10,"motion_id":"yaw_test_001","axes":{"yaw":{"target_deg":15,"speed_dps":18}}}'

STUBS = {
    "freertos/FreeRTOS.h": """#pragma once
#include <stdint.h>
typedef uint32_t TickType_t;
typedef int BaseType_t;
#define pdTRUE 1
#define portMAX_DELAY UINT32_MAX
""",
    "freertos/semphr.h": """#pragma once
#include "FreeRTOS.h"
typedef void *SemaphoreHandle_t;
SemaphoreHandle_t xSemaphoreCreateMutex(void);
BaseType_t xSemaphoreTake(SemaphoreHandle_t, TickType_t);
BaseType_t xSemaphoreGive(SemaphoreHandle_t);
""",
    "esp_log.h": """#pragma once
#include <stdlib.h>
#include <stdarg.h>
typedef int (*vprintf_like_t)(const char *, va_list);
vprintf_like_t esp_log_set_vprintf(vprintf_like_t);
#define ESP_OK 0
#define ESP_ERR_NO_MEM 2
#define ESP_LOGI(tag, ...) ((void)(tag))
#define ESP_LOGW(tag, ...) ((void)(tag))
#define ESP_ERROR_CHECK(result) do { if ((result) != 0) abort(); } while (0)
""",
    "driver/uart.h": """#pragma once
#include <stddef.h>
#include "freertos/FreeRTOS.h"
#define UART_NUM_0 0
#define UART_DATA_8_BITS 8
#define UART_PARITY_DISABLE 0
#define UART_STOP_BITS_1 1
#define UART_HW_FLOWCTRL_DISABLE 0
#define UART_SCLK_DEFAULT 0
typedef struct { int baud_rate, data_bits, parity, stop_bits, flow_ctrl, source_clk; } uart_config_t;
int uart_driver_install(int, int, int, int, void *, int);
int uart_param_config(int, const uart_config_t *);
int uart_read_bytes(int, void *, unsigned int, TickType_t);
int uart_write_bytes(int, const void *, size_t);
""",
}


class InputValidationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        idf = os.environ.get("IDF_PATH")
        if not idf:
            raise RuntimeError("Set IDF_PATH to the existing ESP-IDF installation.")
        cc = os.environ.get("CC") or shutil.which("cc") or shutil.which("gcc") or shutil.which("clang") or shutil.which("tcc")
        if not cc:
            raise RuntimeError("Set CC to a native host C compiler (not the Xtensa compiler).")
        cls.temp = tempfile.TemporaryDirectory(prefix="character-dock-input-tests-")
        cls.addClassCleanup(cls.temp.cleanup)
        build = Path(cls.temp.name)
        for name, content in STUBS.items():
            path = build / "stubs" / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding="utf-8")
        cjson = Path(idf) / "components/json/cJSON"
        includes = [build / "stubs", FIRMWARE / "components/protocol/include",
                    FIRMWARE / "components/serial_transport/include", cjson]
        sources = [FIRMWARE / "components/protocol/json_lexical.c",
                   FIRMWARE / "components/protocol/protocol.c",
                   FIRMWARE / "components/serial_transport/serial_transport.c",
                   cjson / "cJSON.c", Path(__file__).with_name("input_bridge.c")]
        flags = json.loads(os.environ.get("HOST_CFLAGS_JSON", "[]"))
        objects = []
        for index, source in enumerate(sources):
            obj = build / f"source_{index}.obj"
            args = [cc, "-std=c11", "-Wall", "-Wextra", "-DCJSON_HIDE_SYMBOLS", *flags]
            args += [f"-I{path}" for path in includes]
            subprocess.run([*args, "-c", str(source), "-o", str(obj)], check=True)
            objects.append(str(obj))
        cls.exe = build / ("input_tests.exe" if os.name == "nt" else "input_tests")
        args = [cc, *objects, "-o", str(cls.exe)]
        default_link_flags = "[]" if os.name == "nt" else '["-lm"]'
        args += json.loads(os.environ.get("HOST_LDFLAGS_JSON", default_link_flags))
        subprocess.run(args, check=True)

    def run_commands(self, commands):
        data = "".join(f"{mode} {body.hex()}\n" for mode, body in commands)
        result = subprocess.run([str(self.exe)], input=data, text=True, capture_output=True, check=True)
        return [json.loads(line) for line in result.stdout.splitlines()]

    def frame(self, body, ending=b"\n"):
        records = self.run_commands([("frame", body + ending)])
        self.assertEqual(len(records), 1)
        return records[0]

    def assert_rejected(self, body, code="invalid_json", ending=b"\n"):
        record = self.frame(body, ending)
        self.assertEqual(record["motion_calls"], 0)
        self.assertEqual(record["stop_calls"], 0)
        self.assertEqual(record["response"]["type"], "error")
        self.assertEqual(record["response"]["code"], code)
        self.assertIsNone(record["response"]["seq"])
        return record

    def test_ping_stop_motion_lf_and_crlf(self):
        for body, response_type, motions, stops in [(PING, "pong", 0, 0), (STOP, "ack", 0, 1), (MOTION, "ack", 1, 0)]:
            for ending in [b"\n", b"\r\n"]:
                with self.subTest(body=body, ending=ending):
                    record = self.frame(body, ending)
                    self.assertEqual(record["status"], 2)
                    self.assertEqual(record["response"]["type"], response_type)
                    self.assertEqual(record["response"]["seq"], json.loads(body)["seq"])
                    self.assertEqual(record["motion_calls"], motions)
                    self.assertEqual(record["stop_calls"], stops)
                    self.assertEqual(bytes.fromhex(record["line_hex"]), body)

    def test_legal_number_tokens(self):
        tokens = [b"0", b"-0", b"-1", b"1", b"1.0", b"0.5", b"1e3", b"1E-3", b"-12.34e+5"]
        records = self.run_commands([("lex", token) for token in tokens])
        self.assertEqual([r["lexical"] for r in records], [True] * len(tokens))

    def test_illegal_number_tokens(self):
        tokens = [b"01", b"-01", b"+1", b"1.", b".5", b"1e", b"1e+", b"--1", b"00", b"1e-", b"0x10", b"1.2.3", b"NaN", b"Infinity", b"-Infinity"]
        records = self.run_commands([("lex", token) for token in tokens])
        self.assertEqual([r["lexical"] for r in records], [False] * len(tokens))

    def test_legal_numbers_through_protocol(self):
        for target in [b"0", b"-1", b"1.0", b"0.5", b"1E-3", b"-12.34e+0"]:
            with self.subTest(target=target):
                record = self.frame(MOTION.replace(b'"target_deg":15', b'"target_deg":' + target))
                self.assertEqual(record["motion_calls"], 1)
                self.assertEqual(record["response"]["type"], "ack")
        body = MOTION.replace(b'"seq":10', b'"seq":1e1').replace(b'"speed_dps":18', b'"speed_dps":18,"duration_ms":1e3')
        self.assertEqual(self.frame(body)["motion_calls"], 1)

    def test_invalid_motion_numbers_never_reach_controller(self):
        variants = [MOTION.replace(b'"seq":10', b'"seq":01'), MOTION.replace(b'"seq":10', b'"seq":+1')]
        variants += [MOTION.replace(b'"target_deg":15', b'"target_deg":' + value) for value in [b".5", b"1.", b"1e", b"1e+", b"-01", b"--1"]]
        for body in variants:
            with self.subTest(body=body):
                self.assert_rejected(body)

    def test_nul_frame_and_recovery(self):
        for body in [MOTION + b"\x00garbage", b"\x00" + MOTION, MOTION[:20] + b"\x00" + MOTION[20:]]:
            with self.subTest(body=body):
                records = self.run_commands([("frame", body + b"\n" + PING + b"\n")])
                self.assertEqual(len(records), 2)
                first, recovered = records
                self.assertEqual(first["status"], 5)
                self.assertEqual(first["motion_calls"], 0)
                self.assertEqual(first["line_hex"], "")
                self.assertEqual(first["response"]["code"], "invalid_json")
                self.assertIsNone(first["response"]["seq"])
                self.assertEqual(recovered["response"]["type"], "pong")

    def test_cr_inside_number_is_preserved_and_rejected(self):
        body = MOTION.replace(b'"target_deg":15', b'"target_deg":1\r5')
        record = self.assert_rejected(body)
        self.assertEqual(bytes.fromhex(record["line_hex"]), body)

    def test_all_unescaped_string_control_bytes(self):
        for byte in range(32):
            body = MOTION[:-1] + b',"note":"x' + bytes([byte]) + b'y"}'
            with self.subTest(byte=byte):
                if byte == 10:  # Raw LF splits two invalid frames, not a JSON string.
                    records = self.run_commands([("frame", body + b"\n")])
                    self.assertEqual(len(records), 2)
                    self.assertTrue(all(r["motion_calls"] == 0 and r["response"]["code"] == "invalid_json" for r in records))
                else:
                    self.assert_rejected(body)

    def test_escapes_and_numbers_inside_strings(self):
        body = MOTION[:-1] + br',"note":"123 01 +1 \" \\ \/ \b \f \n \r \t \u0041"}'
        self.assertEqual(self.frame(body)["motion_calls"], 1)
        self.assertTrue(self.run_commands([("lex", br'"\u0000"')])[0]["lexical"])

    def test_malformed_escapes(self):
        for text in [br'"\x"', br'"\u12"', br'"\u12xz"', b'"unterminated', b'"trailing\\']:
            with self.subTest(text=text):
                self.assert_rejected(MOTION[:-1] + b',"note":' + text + b"}")

    def test_literals_and_standard_whitespace(self):
        self.assertEqual(self.frame(MOTION[:-1] + b',"note":[true,false,null]}')["motion_calls"], 1)
        for token in [b"truex", b"false0", b"nullfalse", b"TRUE", b"nul"]:
            with self.subTest(token=token):
                self.assert_rejected(MOTION[:-1] + b',"note":' + token + b"}")
        self.assertEqual(self.frame(b" \t\r" + MOTION + b" \t\r")["motion_calls"], 1)
        for whitespace in [b"\x0b", b"\x0c", b"\x1f"]:
            self.assert_rejected(whitespace + MOTION)

    def test_512_byte_limit_lf_crlf_and_recovery(self):
        for length in [511, 512, 513, 514, 1024]:
            body = MOTION + b" " * (length - len(MOTION))
            for ending in [b"\n", b"\r\n"]:
                with self.subTest(length=length, ending=ending):
                    records = self.run_commands([("frame", body + ending + PING + b"\n")])
                    self.assertEqual(len(records), 2)
                    if length <= 512:
                        self.assertEqual(records[0]["motion_calls"], 1)
                        self.assertEqual(len(bytes.fromhex(records[0]["line_hex"])), length)
                    else:
                        self.assertEqual(records[0]["status"], 3)
                        self.assertEqual(records[0]["response"]["code"], "message_too_large")
                        self.assertEqual(records[0]["motion_calls"], 0)
                    self.assertEqual(records[1]["response"]["type"], "pong")
        self.assert_rejected(MOTION + b"\x00" + b"x" * 600, "message_too_large")

    def test_partial_frames_multiple_frames_and_empty_lines(self):
        records = self.run_commands([("frame", b"\n\r\n" + MOTION[:20]), ("frame", MOTION[20:] + b"\r"),
                                     ("frame", b"\n" + PING + b"\n")])
        self.assertEqual(len(records), 2)
        self.assertEqual(records[0]["motion_calls"], 1)
        self.assertEqual(records[1]["response"]["type"], "pong")

    def test_utf8_and_raw_nul_in_lexical_function(self):
        self.assertTrue(self.run_commands([("lex", '"中文😀"'.encode("utf-8"))])[0]["lexical"])
        for value in [b'"\xc0\xaf"', b'"\xed\xa0\x80"', b'"\xf4\x90\x80\x80"', b'"\xe4\xb8"', b'"a\x00b"']:
            self.assertFalse(self.run_commands([("lex", value)])[0]["lexical"])

    def test_structure_still_checked_by_cjson(self):
        for body in [MOTION + b"{}", MOTION[:-1], MOTION.replace(b'"seq":10,', b'"seq":10,,')]:
            self.assert_rejected(body)


if __name__ == "__main__":
    unittest.main()
