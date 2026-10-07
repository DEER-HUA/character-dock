"""Compile the production observer/state helpers; use task/I2C shims, never real hardware."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

from test_motion_worker import STUBS as WORKER_STUBS, FIRMWARE


STUBS = {
    **WORKER_STUBS,
    "freertos/FreeRTOS.h": WORKER_STUBS["freertos/FreeRTOS.h"] + """
#define pdFALSE 0
// TinyCC 0.9.27 lacks C11 static_assert; preserve the compile-time condition.
#ifdef __TINYC__
#define _Static_assert(condition, message) typedef char host_observer_static_assert[(condition) ? 1 : -1]
#endif
""",
    "freertos/task.h": """#pragma once
#include "freertos/FreeRTOS.h"
typedef void *TaskHandle_t;
typedef void (*TaskFunction_t)(void *);
BaseType_t xTaskCreate(TaskFunction_t, const char *, uint32_t, void *, unsigned int, TaskHandle_t *);
TickType_t xTaskGetTickCount(void);
BaseType_t xTaskDelayUntil(TickType_t *, TickType_t);
void vTaskDelay(TickType_t);
void vTaskDelete(TaskHandle_t);
""",
    "driver/i2c_master.h": """#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include "esp_err.h"
#define GPIO_NUM_8 8
#define GPIO_NUM_9 9
#define I2C_CLK_SRC_DEFAULT 0
#define I2C_ADDR_BIT_LEN_7 0
typedef void *i2c_master_bus_handle_t;
typedef void *i2c_master_dev_handle_t;
typedef struct {
    int i2c_port, sda_io_num, scl_io_num, clk_source, glitch_ignore_cnt;
    struct { bool enable_internal_pullup; } flags;
} i2c_master_bus_config_t;
typedef struct {
    int dev_addr_length;
    uint16_t device_address;
    uint32_t scl_speed_hz;
} i2c_device_config_t;
esp_err_t i2c_new_master_bus(const i2c_master_bus_config_t *, i2c_master_bus_handle_t *);
esp_err_t i2c_master_bus_add_device(i2c_master_bus_handle_t, const i2c_device_config_t *, i2c_master_dev_handle_t *);
esp_err_t i2c_master_probe(i2c_master_bus_handle_t, uint16_t, int);
esp_err_t i2c_master_transmit_receive(i2c_master_dev_handle_t, const uint8_t *, size_t, uint8_t *, size_t, int);
esp_err_t i2c_master_bus_rm_device(i2c_master_dev_handle_t);
esp_err_t i2c_del_master_bus(i2c_master_bus_handle_t);
""",
}


class YawObserverTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cc = os.environ.get("CC") or shutil.which("cc") or shutil.which("gcc") or shutil.which("clang") or shutil.which("tcc")
        if not cc:
            raise RuntimeError("Set CC to a native host C compiler.")
        cls.temp = tempfile.TemporaryDirectory(prefix="character-dock-observer-tests-")
        cls.addClassCleanup(cls.temp.cleanup)
        build = Path(cls.temp.name)
        for name, content in STUBS.items():
            guard = "HOST_" + name.upper().replace("/", "_").replace(".", "_")
            content = content.replace("#pragma once", f"#ifndef {guard}\n#define {guard}") + "\n#endif\n"
            path = build / "stubs" / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding="utf-8")
        component = FIRMWARE / "components/yaw_observer"
        cls.exe = build / ("observer.exe" if os.name == "nt" else "observer")
        subprocess.run([cc, "-std=c11", "-Wall", "-Wextra",
                        *json.loads(os.environ.get("HOST_CFLAGS_JSON", "[]")),
                        *[f"-I{p}" for p in [build / "stubs", component, component / "include"]],
                        str(component / "yaw_observer_state.c"), str(component / "yaw_observer.c"),
                        str(Path(__file__).with_name("yaw_observer_cases.c")), "-o", str(cls.exe),
                        *json.loads(os.environ.get("HOST_LDFLAGS_JSON", "[]" if os.name == "nt" else '["-lm"]'))], check=True)

    def case(self, name):
        result = subprocess.run([str(self.exe), name], capture_output=True, text=True, check=True, timeout=10)
        self.assertEqual(result.stdout.strip(), "OK")

    def test_raw_delta_increase(self): self.case("delta_increase")
    def test_raw_delta_decrease(self): self.case("delta_decrease")
    def test_raw_wrap_forward(self): self.case("wrap_forward")
    def test_raw_wrap_reverse(self): self.case("wrap_reverse")
    def test_half_turn_and_12_bit_mask(self): self.case("delta_bounds")
    def test_positive_yaw_raw_decrease(self): self.case("canonical")
    def test_accumulation_across_multiple_wraps(self): self.case("multi_wrap")
    def test_invalid_magnet_retains_good_sample(self): self.case("bad_magnet")
    def test_invalid_read_retains_good_sample(self): self.case("bad_read")
    def test_first_valid_sample_establishes_only_observer_zero(self): self.case("first_valid")
    def test_recovery_does_not_invent_motion_across_a_gap(self): self.case("reanchor")
    def test_delayed_sampling_marks_continuity_lost(self): self.case("long_gap")
    def test_snapshot_getter_performs_no_i2c_and_returns_a_copy(self): self.case("snapshot")
    def test_task_and_i2c_configuration_masks_register_values(self): self.case("task_config")
    def test_task_allocation_failure_is_optional(self): self.case("task_fail")
    def test_bus_initialization_failure_is_optional(self): self.case("bus_fail")
    def test_device_initialization_failure_releases_bus(self): self.case("device_fail")
    def test_missing_sensor_is_retried_without_recreating_bus(self): self.case("probe_recovery")
    def test_partial_read_failure_invalidates_and_recovers(self): self.case("read_recovery")
    def test_logs_are_rate_limited_and_callbacks_run_outside_snapshot_lock(self): self.case("logs")
    def test_flapping_magnet_health_cannot_log_at_sampling_rate(self): self.case("flapping")


if __name__ == "__main__":
    unittest.main()
