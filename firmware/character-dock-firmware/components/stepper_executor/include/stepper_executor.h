#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "driver/gpio.h"
#include "esp_err.h"
#include "freertos/FreeRTOS.h"

typedef struct stepper_executor stepper_executor_t;

typedef enum {
    STEPPER_EXECUTOR_READY,
    STEPPER_EXECUTOR_RUNNING,
    STEPPER_EXECUTOR_DONE,
    STEPPER_EXECUTOR_STOPPING,
    STEPPER_EXECUTOR_STOPPED,
    STEPPER_EXECUTOR_FAULT,
} stepper_executor_state_t;

typedef struct {
    gpio_num_t step_gpio;
    gpio_num_t dir_gpio;
    gpio_num_t en_gpio;
    size_t max_pulses;
} stepper_executor_config_t;

// Pure timing helpers: no GPIO/RMT access. The returned integer profile is used unchanged by start.
esp_err_t stepper_executor_validate_profile(const uint32_t *period_us, size_t pulse_count);
esp_err_t stepper_executor_build_profile(size_t pulse_count, double peak_pps, double start_pps,
                                       size_t max_ramp_pulses, uint32_t *period_us,
                                       size_t capacity, uint64_t *waveform_us);

// Serialize calls on the core that initialized the channel; wait or stop before restarting.
esp_err_t stepper_executor_init(const stepper_executor_config_t *config, stepper_executor_t **out);
esp_err_t stepper_executor_enable(stepper_executor_t *axis, bool enable);
esp_err_t stepper_executor_start(stepper_executor_t *axis, int dir_level,
                                 const uint32_t *period_us, size_t pulse_count);
esp_err_t stepper_executor_wait(stepper_executor_t *axis, TickType_t timeout_ticks);
// Monotonic executor-local identity, independent of the controller transaction.
esp_err_t stepper_executor_start_burst(stepper_executor_t *axis, int dir_level,
    const uint32_t *period_us, size_t pulse_count, uint32_t *burst_ticket);
esp_err_t stepper_executor_wait_burst(stepper_executor_t *axis, uint32_t burst_ticket, TickType_t timeout_ticks);
// Successful stop forces STEP LOW and preserves EN; disable driver explicitly for cleanup.
esp_err_t stepper_executor_stop(stepper_executor_t *axis);
// ESP_OK proves EN HIGH isolation, even if best-effort RMT/STEP cleanup failed.
// Always latches FAULT; a non-OK return does NOT prove isolation and must not release the transaction.
esp_err_t stepper_executor_fault_cleanup(stepper_executor_t *axis);
stepper_executor_state_t stepper_executor_state(const stepper_executor_t *axis);
