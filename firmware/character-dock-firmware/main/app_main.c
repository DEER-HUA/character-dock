#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_log.h"
#include "sdkconfig.h"

#include <stdbool.h>

#include "protocol.h"
#include "serial_transport.h"
#include "status_reporter.h"
#include "stepper_executor.h"

#define FIRMWARE_VERSION "0.1.0"
#define MOTOR_STEP_GPIO GPIO_NUM_4
#define MOTOR_DIR_GPIO GPIO_NUM_5
#define MOTOR_EN_GPIO GPIO_NUM_6
#define MOTOR_TEST_TOTAL_PULSES 800
#define MOTOR_TEST_ACCEL_PULSES 200
#define MOTOR_TEST_CRUISE_PULSES 400
#define MOTOR_TEST_DECEL_PULSES 200
#define MOTOR_TEST_START_SPEED_PPS 160
#define MOTOR_TEST_MAX_SPEED_PPS 500
#define MOTOR_TEST_STEP_HIGH_US 10
#define MOTOR_TEST_CONCURRENT_PAIRS 5
#define MOTOR_TEST_STOP_BIT 1U
#define MOTOR_TEST_RESTART_PULSES 80
#define MOTOR_TEST_RESTART_HOLD_MS 5000

#if MOTOR_TEST_ACCEL_PULSES + MOTOR_TEST_CRUISE_PULSES + MOTOR_TEST_DECEL_PULSES != MOTOR_TEST_TOTAL_PULSES
#error "Motor STEP profile segments must match the total pulse count"
#endif

#if MOTOR_TEST_ACCEL_PULSES != MOTOR_TEST_DECEL_PULSES
#error "Motor STEP acceleration and deceleration segments must be symmetric"
#endif

#if MOTOR_TEST_ACCEL_PULSES < 2
#error "Motor STEP ramps must contain at least two pulses"
#endif

#if MOTOR_TEST_START_SPEED_PPS == 0 || MOTOR_TEST_START_SPEED_PPS > MOTOR_TEST_MAX_SPEED_PPS
#error "Motor STEP profile speeds are invalid"
#endif

#if (1000000 / MOTOR_TEST_MAX_SPEED_PPS) <= MOTOR_TEST_STEP_HIGH_US
#error "Motor STEP high pulse must be shorter than the maximum-speed period"
#endif

static const char *TAG = "character_dock";

static uint32_t motor_test_periods[MOTOR_TEST_TOTAL_PULSES];
static uint32_t motor_restart_periods[MOTOR_TEST_RESTART_PULSES];

typedef enum {
    MOTOR_PROFILE_COMPLETE,
    MOTOR_PROFILE_STOPPED,
    MOTOR_PROFILE_FAILED,
} motor_profile_result_t;

static bool motor_request_stop(void *context)
{
    const bool accepted = xTaskNotify((TaskHandle_t)context, MOTOR_TEST_STOP_BIT, eSetBits) == pdPASS;
    if (accepted) {
        ESP_LOGI(TAG, "stop received / accepted");
    }
    return accepted;
}

static motor_profile_result_t motor_apply_stop(stepper_executor_t *axis)
{
    const esp_err_t err = stepper_executor_stop(axis);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "RMT stop failed: %s", esp_err_to_name(err));
        return MOTOR_PROFILE_FAILED;
    }
    ESP_LOGI(TAG, "RMT motion stopped; STEP LOW; driver enable state unchanged");
    return MOTOR_PROFILE_STOPPED;
}

static motor_profile_result_t motor_delay_or_stop(stepper_executor_t *axis, TickType_t ticks)
{
    uint32_t bits = 0;
    if (xTaskNotifyWait(0, MOTOR_TEST_STOP_BIT, &bits, ticks) == pdTRUE &&
        (bits & MOTOR_TEST_STOP_BIT)) {
        return motor_apply_stop(axis);
    }
    return MOTOR_PROFILE_COMPLETE;
}

static uint32_t motor_bringup_ramp_speed_pps(uint32_t pulse_index)
{
    const uint32_t speed_range_pps = MOTOR_TEST_MAX_SPEED_PPS - MOTOR_TEST_START_SPEED_PPS;
    const uint32_t ramp_intervals = MOTOR_TEST_ACCEL_PULSES - 1;

    return MOTOR_TEST_START_SPEED_PPS + (speed_range_pps * pulse_index) / ramp_intervals;
}

static void motor_bringup_prepare_profile(void)
{
    for (uint32_t pulse = 0; pulse < MOTOR_TEST_ACCEL_PULSES; ++pulse) {
        motor_test_periods[pulse] = 1000000U / motor_bringup_ramp_speed_pps(pulse);
    }

    for (uint32_t pulse = 0; pulse < MOTOR_TEST_CRUISE_PULSES; ++pulse) {
        motor_test_periods[MOTOR_TEST_ACCEL_PULSES + pulse] =
            1000000U / MOTOR_TEST_MAX_SPEED_PPS;
    }

    for (uint32_t pulse = 0; pulse < MOTOR_TEST_DECEL_PULSES; ++pulse) {
        const uint32_t mirrored_index = MOTOR_TEST_ACCEL_PULSES - 1 - pulse;
        motor_test_periods[MOTOR_TEST_ACCEL_PULSES + MOTOR_TEST_CRUISE_PULSES + pulse] =
            1000000U / motor_bringup_ramp_speed_pps(mirrored_index);
    }
}

static void motor_bringup_disable(stepper_executor_t *axis)
{
    const esp_err_t stop_err = stepper_executor_stop(axis);
    const esp_err_t en_err = stepper_executor_enable(axis, false);
    if (stop_err != ESP_OK || en_err != ESP_OK) {
        ESP_LOGE(TAG, "failed to confirm safe motor outputs (STEP=%s, EN=%s)",
                 esp_err_to_name(stop_err), esp_err_to_name(en_err));
    } else {
        ESP_LOGI(TAG, "Motor test cleanup complete; driver disabled");
    }
}

static motor_profile_result_t motor_wait_motion(stepper_executor_t *axis)
{
    const TickType_t started = xTaskGetTickCount();
    for (;;) {
        const motor_profile_result_t stop_result = motor_delay_or_stop(axis, 0);
        if (stop_result != MOTOR_PROFILE_COMPLETE) {
            return stop_result;
        }
        const esp_err_t err = stepper_executor_wait(axis, pdMS_TO_TICKS(10));
        if (err == ESP_OK) {
            return MOTOR_PROFILE_COMPLETE;
        }
        if (err != ESP_ERR_TIMEOUT ||
            xTaskGetTickCount() - started >= pdMS_TO_TICKS(10000)) {
            ESP_LOGE(TAG, "RMT profile failed: %s", esp_err_to_name(err));
            return MOTOR_PROFILE_FAILED;
        }
    }
}

static motor_profile_result_t motor_bringup_run_profile(stepper_executor_t *axis, int dir_level,
                                                       unsigned pair, bool *interrupted_motion)
{
    *interrupted_motion = false;
    const motor_profile_result_t stop_result = motor_delay_or_stop(axis, 0);
    if (stop_result != MOTOR_PROFILE_COMPLETE) {
        return stop_result;
    }
    esp_err_t err = stepper_executor_start(axis, dir_level, motor_test_periods, MOTOR_TEST_TOTAL_PULSES);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "RMT profile failed: %s", esp_err_to_name(err));
        return MOTOR_PROFILE_FAILED;
    }
    ESP_LOGI(TAG, "RMT motion active: pair %u/%u, %s, 800 pulses, 160 -> 500 -> 160 pps",
             pair, (unsigned)MOTOR_TEST_CONCURRENT_PAIRS, dir_level ? "reverse" : "forward");
    const motor_profile_result_t result = motor_wait_motion(axis);
    *interrupted_motion = result == MOTOR_PROFILE_STOPPED;
    if (result == MOTOR_PROFILE_COMPLETE) {
        ESP_LOGI(TAG, "RMT motion complete: pair %u/%u, %s",
                 pair, (unsigned)MOTOR_TEST_CONCURRENT_PAIRS, dir_level ? "reverse" : "forward");
    }
    return result;
}

static void motor_restart_test(stepper_executor_t *axis, int dir_level)
{
    ESP_LOGW(TAG, "restart test armed: hold EN LOW for 5 seconds, then NEW 80 pulses at 160 pps; stop again to cancel");
    const motor_profile_result_t hold = motor_delay_or_stop(axis, pdMS_TO_TICKS(MOTOR_TEST_RESTART_HOLD_MS));
    if (hold != MOTOR_PROFILE_COMPLETE) {
        if (hold == MOTOR_PROFILE_FAILED) {
            motor_bringup_disable(axis);
        } else {
            ESP_LOGI(TAG, "restart test cancelled; holding position");
        }
        return;
    }
    for (unsigned i = 0; i < MOTOR_TEST_RESTART_PULSES; ++i) {
        motor_restart_periods[i] = 1000000U / MOTOR_TEST_START_SPEED_PPS;
    }
    ESP_LOGI(TAG, "restart test starting: NEW 80 pulses, same direction, 160 pps");
    const esp_err_t err = stepper_executor_start(axis, dir_level, motor_restart_periods,
                                                MOTOR_TEST_RESTART_PULSES);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "restart test failed to start: %s", esp_err_to_name(err));
        motor_bringup_disable(axis);
        return;
    }
    const motor_profile_result_t result = motor_wait_motion(axis);
    if (result == MOTOR_PROFILE_STOPPED) {
        ESP_LOGI(TAG, "restart test interrupted; holding position");
        return;
    }
    if (result == MOTOR_PROFILE_FAILED) {
        motor_bringup_disable(axis);
        return;
    }
    ESP_LOGI(TAG, "restart test complete: NEW 80 pulses finished");
    const motor_profile_result_t final_hold = motor_delay_or_stop(axis, pdMS_TO_TICKS(1000));
    if (final_hold != MOTOR_PROFILE_STOPPED) {
        motor_bringup_disable(axis);
    }
}

static void motor_bringup_run_once(stepper_executor_t *axis)
{
    for (int remaining_seconds = 10; remaining_seconds > 0; remaining_seconds -= 2) {
        ESP_LOGW(TAG,
                 "Motor bring-up starts in %d seconds; keep wiring unchanged and enable 24V only when ready",
                 remaining_seconds);
        const motor_profile_result_t result = motor_delay_or_stop(axis, pdMS_TO_TICKS(2000));
        if (result != MOTOR_PROFILE_COMPLETE) {
            if (result == MOTOR_PROFILE_FAILED) {
                motor_bringup_disable(axis);
            }
            return;
        }
    }

    motor_bringup_prepare_profile();
    if (stepper_executor_enable(axis, true) != ESP_OK) {
        ESP_LOGE(TAG, "failed to start motor bring-up sequence");
        motor_bringup_disable(axis);
        return;
    }

    ESP_LOGI(TAG, "stop test starting: up to 5 forward/reverse pairs; send stop during RMT motion active");
    const motor_profile_result_t enabled_wait = motor_delay_or_stop(axis, pdMS_TO_TICKS(500));
    if (enabled_wait != MOTOR_PROFILE_COMPLETE) {
        if (enabled_wait == MOTOR_PROFILE_FAILED) {
            motor_bringup_disable(axis);
        }
        return;
    }
    for (unsigned pair = 1; pair <= MOTOR_TEST_CONCURRENT_PAIRS; ++pair) {
        for (int dir_level = 0; dir_level <= 1; ++dir_level) {
            bool interrupted_motion = false;
            const motor_profile_result_t result =
                motor_bringup_run_profile(axis, dir_level, pair, &interrupted_motion);
            if (result == MOTOR_PROFILE_STOPPED) {
                // Discard the rest of the harness; restart is a separate, short test transaction.
                if (interrupted_motion) {
                    motor_restart_test(axis, dir_level);
                }
                return;
            }
            if (result == MOTOR_PROFILE_FAILED) {
                motor_bringup_disable(axis);
                return;
            }
            const motor_profile_result_t pause = motor_delay_or_stop(axis, pdMS_TO_TICKS(1000));
            if (pause != MOTOR_PROFILE_COMPLETE) {
                if (pause == MOTOR_PROFILE_FAILED) {
                    motor_bringup_disable(axis);
                }
                return;
            }
        }
    }

    motor_bringup_disable(axis);
}

static void motor_bringup_task(void *arg)
{
    motor_bringup_run_once(arg);
    // Keep the stop target valid after the finite test, including during an indefinite hold.
    for (;;) {
        if (motor_delay_or_stop(arg, portMAX_DELAY) == MOTOR_PROFILE_FAILED) {
            motor_bringup_disable(arg);
        }
    }
}

void app_main(void)
{
    stepper_executor_t *yaw_axis = NULL;
    const stepper_executor_config_t yaw_config = {
        .step_gpio = MOTOR_STEP_GPIO,
        .dir_gpio = MOTOR_DIR_GPIO,
        .en_gpio = MOTOR_EN_GPIO,
        .max_pulses = MOTOR_TEST_TOTAL_PULSES,
    };
    const esp_err_t motor_err = stepper_executor_init(&yaw_config, &yaw_axis);

    ESP_LOGI(TAG, "Character Dock firmware starting");
    ESP_LOGI(TAG, "target %s", CONFIG_IDF_TARGET);
    ESP_LOGI(TAG, "firmware version %s", FIRMWARE_VERSION);

    if (motor_err != ESP_OK) {
        ESP_LOGE(TAG, "motor bring-up skipped because executor init failed: %s",
                 esp_err_to_name(motor_err));
    }

    serial_transport_init();
    protocol_init(FIRMWARE_VERSION);
    status_reporter_init();

    if (yaw_axis) {
        TaskHandle_t motor_task = NULL;
        // Keep the RMT owner on its interrupt allocation core; UART remains in app_main.
        if (xTaskCreatePinnedToCore(motor_bringup_task, "motor_stop_test", 4096, yaw_axis,
                                    tskIDLE_PRIORITY + 1, &motor_task, xPortGetCoreID()) != pdPASS) {
            ESP_LOGE(TAG, "motor bring-up skipped because test task creation failed");
            motor_bringup_disable(yaw_axis);
        } else {
            protocol_set_stop_handler(motor_request_stop, motor_task);
        }
    }

    while (true) {
        char line[SERIAL_TRANSPORT_LINE_BUFFER_SIZE];
        char response[PROTOCOL_BUFFER_SIZE];
        const serial_transport_read_result_t read_result =
            serial_transport_read_line(line, sizeof(line), pdMS_TO_TICKS(100));

        if (read_result == SERIAL_TRANSPORT_READ_LINE) {
            if (protocol_build_response(line, response, sizeof(response))) {
                serial_transport_write_line(response);
            }
        } else if (read_result == SERIAL_TRANSPORT_READ_LINE_TOO_LARGE) {
            if (protocol_build_error_response(false,
                                              0,
                                              "message_too_large",
                                              "json message exceeds 512 bytes",
                                              response,
                                              sizeof(response))) {
                serial_transport_write_line(response);
            }
        } else if (read_result == SERIAL_TRANSPORT_READ_ERROR) {
            ESP_LOGW(TAG, "serial transport read error");
            vTaskDelay(pdMS_TO_TICKS(10));
        } else if (read_result == SERIAL_TRANSPORT_READ_NONE) {
            vTaskDelay(pdMS_TO_TICKS(10));
        }
    }
}
