"""Real executor/profile C code; GPIO, RMT and ISR delivery are host-only deterministic shims."""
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
    "stdatomic.h": """#pragma once
// Serialized fault-injection model only, not an atomic/concurrency verification.
typedef int atomic_int;
#define atomic_init(p, v) (*(p) = (v))
#define atomic_load(p) (*(p))
#define atomic_store(p, v) (*(p) = (v))
static inline int atomic_compare_exchange_strong(int *p, int *expected, int desired) {
    if (*p != *expected) { *expected = *p; return 0; } *p = desired; return 1;
}
""",
    "driver/gpio.h": """#pragma once
#include <stdint.h>
#include "esp_err.h"
typedef int gpio_num_t;
#define GPIO_MODE_OUTPUT 1
#define GPIO_INTR_DISABLE 0
#define GPIO_IS_VALID_OUTPUT_GPIO(pin) ((pin) >= 0 && (pin) < 48)
typedef struct { uint64_t pin_bit_mask; int mode, intr_type; } gpio_config_t;
esp_err_t gpio_set_level(gpio_num_t, uint32_t);
esp_err_t gpio_set_direction(gpio_num_t, int);
esp_err_t gpio_config(const gpio_config_t *);
""",
    "freertos/semphr.h": """#pragma once
#include "FreeRTOS.h"
typedef void *SemaphoreHandle_t;
SemaphoreHandle_t xSemaphoreCreateBinary(void);
BaseType_t xSemaphoreTake(SemaphoreHandle_t, TickType_t);
BaseType_t xSemaphoreGiveFromISR(SemaphoreHandle_t, BaseType_t *);
void vSemaphoreDelete(SemaphoreHandle_t);
""",
    "driver/rmt_tx.h": """#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include "esp_err.h"
typedef void *rmt_channel_handle_t;
typedef void *rmt_encoder_handle_t;
typedef struct { uint32_t duration0:15, level0:1, duration1:15, level1:1; } rmt_symbol_word_t;
typedef struct { size_t num_symbols; } rmt_tx_done_event_data_t;
typedef struct { bool (*on_trans_done)(rmt_channel_handle_t, const rmt_tx_done_event_data_t *, void *); } rmt_tx_event_callbacks_t;
typedef struct {
    int gpio_num, clk_src, resolution_hz, mem_block_symbols, trans_queue_depth;
    struct { bool with_dma; int init_level; } flags;
} rmt_tx_channel_config_t;
typedef struct { int unused; } rmt_copy_encoder_config_t;
typedef struct { int loop_count; struct { int eot_level, queue_nonblocking; } flags; } rmt_transmit_config_t;
#define RMT_CLK_SRC_DEFAULT 0
esp_err_t rmt_new_tx_channel(const rmt_tx_channel_config_t *, rmt_channel_handle_t *);
esp_err_t rmt_new_copy_encoder(const rmt_copy_encoder_config_t *, rmt_encoder_handle_t *);
esp_err_t rmt_tx_register_event_callbacks(rmt_channel_handle_t, const rmt_tx_event_callbacks_t *, void *);
esp_err_t rmt_del_encoder(rmt_encoder_handle_t);
esp_err_t rmt_del_channel(rmt_channel_handle_t);
esp_err_t rmt_tx_switch_gpio(rmt_channel_handle_t, int, bool);
esp_err_t rmt_enable(rmt_channel_handle_t);
esp_err_t rmt_disable(rmt_channel_handle_t);
esp_err_t rmt_transmit(rmt_channel_handle_t, rmt_encoder_handle_t, const void *, size_t, const rmt_transmit_config_t *);
esp_err_t rmt_encoder_reset(rmt_encoder_handle_t);
""",
}
STUBS["freertos/FreeRTOS.h"] += "\n#define pdFALSE 0\n"


class StepperExecutorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cc = os.environ.get("CC") or shutil.which("cc") or shutil.which("gcc") or shutil.which("clang") or shutil.which("tcc")
        if not cc:
            raise RuntimeError("Set CC to a native compiler.")
        cls.temp = tempfile.TemporaryDirectory(prefix="character-dock-executor-tests-")
        cls.addClassCleanup(cls.temp.cleanup)
        build = Path(cls.temp.name)
        for name, content in STUBS.items():
            guard = "HOST_" + name.upper().replace("/", "_").replace(".", "_")
            content = content.replace("#pragma once", f"#ifndef {guard}\n#define {guard}") + "\n#endif\n"
            path = build / "stubs" / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding="utf-8")
        component = FIRMWARE / "components/stepper_executor"
        cls.exe = build / ("executor.exe" if os.name == "nt" else "executor")
        subprocess.run([cc, "-std=c11", "-Wall", "-Wextra",
                        *json.loads(os.environ.get("HOST_CFLAGS_JSON", "[]")),
                        *[f"-I{p}" for p in [build / "stubs", component / "include"]],
                        str(component / "stepper_profile.c"),
                        str(Path(__file__).with_name("stepper_executor_cases.c")), "-o", str(cls.exe),
                        *json.loads(os.environ.get("HOST_LDFLAGS_JSON", "[]" if os.name == "nt" else '["-lm"]'))], check=True)

    def case(self, name):
        result = subprocess.run([str(self.exe), name], capture_output=True, text=True, check=True, timeout=10)
        self.assertEqual(result.stdout.strip(), "OK")

    def test_exact_minimum_rate_preflight_and_real_start(self): self.case("min_rate")
    def test_rounding_just_inside_low_limit(self): self.case("low_inside")
    def test_rounding_just_outside_low_limit(self): self.case("low_outside")
    def test_rounding_just_inside_high_limit(self): self.case("high_inside")
    def test_rounding_just_outside_high_limit(self): self.case("high_outside")
    def test_18_dps_160_pps_baseline_unchanged(self): self.case("baseline")
    def test_ramp_mirror_integer_waveform_unchanged(self): self.case("ramp")
    def test_zero_steps_never_start(self): self.case("zero")
    def test_invalid_inputs_never_start(self): self.case("invalid")
    def test_rmt_disable_failure_isolated_and_fault_latched(self): self.case("disable_fail")
    def test_en_failure_does_not_claim_isolation(self): self.case("en_fail")
    def test_failed_step_reclamation_still_isolated_by_en(self): self.case("step_cleanup_fail")
    def test_normal_stop_preserves_en(self): self.case("normal_stop")
    def test_pending_fault_is_collected_without_waiting(self): self.case("fault_poll")
    def test_pending_completion_is_collected_without_waiting(self): self.case("done_poll")
    def test_old_burst_completion_cannot_finish_equal_length_new_burst(self): self.case("old_burst")
    def test_stale_wait_ticket_cannot_consume_new_completion(self): self.case("old_ticket")


if __name__ == "__main__": unittest.main()
