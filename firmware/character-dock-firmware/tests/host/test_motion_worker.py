"""Run the actual yaw worker with deterministic task/executor shims, without hardware."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


FIRMWARE = Path(__file__).resolve().parents[2]
STUBS = {
    "freertos/FreeRTOS.h": """#pragma once
#include <stdint.h>
typedef uint32_t TickType_t;
typedef int BaseType_t;
typedef int portMUX_TYPE;
#define portMUX_INITIALIZER_UNLOCKED 0
#define pdTRUE 1
#define pdPASS 1
#define portMAX_DELAY UINT32_MAX
#define tskIDLE_PRIORITY 0
#define pdMS_TO_TICKS(ms) (ms)
void host_enter(portMUX_TYPE *);
void host_exit(portMUX_TYPE *);
#define portENTER_CRITICAL(lock) host_enter(lock)
#define portEXIT_CRITICAL(lock) host_exit(lock)
""",
    "freertos/task.h": """#pragma once
#include "freertos/FreeRTOS.h"
typedef void *TaskHandle_t;
typedef void (*TaskFunction_t)(void *);
BaseType_t xTaskCreatePinnedToCore(TaskFunction_t, const char *, uint32_t, void *,
                                 unsigned int, TaskHandle_t *, int);
BaseType_t xTaskNotifyGive(TaskHandle_t);
uint32_t ulTaskNotifyTake(BaseType_t, TickType_t);
static inline int xPortGetCoreID(void) { return 0; }
""",
    "esp_err.h": """#pragma once
typedef int esp_err_t;
#define ESP_OK 0
#define ESP_ERR_INVALID_ARG 1
#define ESP_ERR_NO_MEM 2
#define ESP_ERR_TIMEOUT 3
#define ESP_ERR_INVALID_STATE 4
static inline const char *esp_err_to_name(esp_err_t err) { (void)err; return "shim"; }
""",
    "esp_log.h": """#pragma once
void host_log(const char *, const char *, ...);
#define ESP_LOGI(...) host_log(__VA_ARGS__)
#define ESP_LOGW(...) host_log(__VA_ARGS__)
#define ESP_LOGE(...) host_log(__VA_ARGS__)
""",
    "stepper_executor.h": """#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include "esp_err.h"
#include "freertos/FreeRTOS.h"
typedef struct stepper_executor stepper_executor_t;
typedef struct { int step_gpio, dir_gpio, en_gpio; size_t max_pulses; } stepper_executor_config_t;
esp_err_t stepper_executor_init(const stepper_executor_config_t *, stepper_executor_t **);
esp_err_t stepper_executor_enable(stepper_executor_t *, bool);
esp_err_t stepper_executor_start(stepper_executor_t *, int, const uint32_t *, size_t);
esp_err_t stepper_executor_wait(stepper_executor_t *, TickType_t);
esp_err_t stepper_executor_stop(stepper_executor_t *);
""",
}


class MotionWorkerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cc = os.environ.get("CC") or shutil.which("cc") or shutil.which("gcc") or shutil.which("clang") or shutil.which("tcc")
        if not cc:
            raise RuntimeError("Set CC to a native host C compiler (not the Xtensa compiler).")
        cls.temp = tempfile.TemporaryDirectory(prefix="character-dock-worker-tests-")
        cls.addClassCleanup(cls.temp.cleanup)
        build = Path(cls.temp.name)
        for name, content in STUBS.items():
            path = build / "stubs" / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding="utf-8")
        cls.exe = build / ("worker.exe" if os.name == "nt" else "worker")
        component = FIRMWARE / "components/motion_controller"
        includes = [build / "stubs", component, component / "include",
                    FIRMWARE / "components/protocol/include"]
        subprocess.run([cc, "-std=c11", "-Wall", "-Wextra",
                        *json.loads(os.environ.get("HOST_CFLAGS_JSON", "[]")),
                        *[f"-I{path}" for path in includes],
                        str(component / "motion_transaction.c"),
                        str(Path(__file__).with_name("motion_worker_cases.c")),
                        "-o", str(cls.exe),
                        *json.loads(os.environ.get("HOST_LDFLAGS_JSON", "[]" if os.name == "nt" else '["-lm"]'))], check=True)

    def case(self, name):
        result = subprocess.run([str(self.exe), name], capture_output=True, text=True, check=True)
        self.assertEqual(result.stdout.strip(), "OK")

    def test_cleanup_keeps_busy_until_executor_stop_finishes(self):
        self.case("cleanup_busy")

    def test_old_stop_wakeup_after_completion_cannot_cancel_b(self):
        self.case("old_wakeup")

    def test_idle_stop_wakeup_before_new_motion(self):
        self.case("idle_stop")

    def test_cancel_before_output_then_new_motion(self):
        self.case("pending_stop")

    def test_late_old_cleanup_has_no_hardware_side_effects(self):
        self.case("late_cleanup")


if __name__ == "__main__":
    unittest.main()
