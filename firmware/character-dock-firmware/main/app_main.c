#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/gpio.h"
#include "esp_log.h"
#include "esp_rom_sys.h"
#include "sdkconfig.h"

#include <stdbool.h>

#include "protocol.h"
#include "serial_transport.h"
#include "status_reporter.h"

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

static bool motor_bringup_gpio_init(void)
{
    esp_err_t err = gpio_set_level(MOTOR_EN_GPIO, 1);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "failed to preload motor EN high: %s", esp_err_to_name(err));
        return false;
    }

    const gpio_config_t en_config = {
        .pin_bit_mask = 1ULL << MOTOR_EN_GPIO,
        .mode = GPIO_MODE_OUTPUT,
        .pull_up_en = GPIO_PULLUP_DISABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type = GPIO_INTR_DISABLE,
    };
    err = gpio_config(&en_config);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "failed to configure motor EN GPIO: %s", esp_err_to_name(err));
        return false;
    }

    err = gpio_set_level(MOTOR_STEP_GPIO, 0);
    if (err == ESP_OK) {
        err = gpio_set_level(MOTOR_DIR_GPIO, 0);
    }
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "failed to preload motor STEP/DIR low: %s", esp_err_to_name(err));
        return false;
    }

    const gpio_config_t step_dir_config = {
        .pin_bit_mask = (1ULL << MOTOR_STEP_GPIO) | (1ULL << MOTOR_DIR_GPIO),
        .mode = GPIO_MODE_OUTPUT,
        .pull_up_en = GPIO_PULLUP_DISABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type = GPIO_INTR_DISABLE,
    };
    err = gpio_config(&step_dir_config);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "failed to configure motor STEP/DIR GPIOs: %s", esp_err_to_name(err));
        return false;
    }

    return true;
}

static uint32_t motor_bringup_ramp_speed_pps(uint32_t pulse_index)
{
    const uint32_t speed_range_pps = MOTOR_TEST_MAX_SPEED_PPS - MOTOR_TEST_START_SPEED_PPS;
    const uint32_t ramp_intervals = MOTOR_TEST_ACCEL_PULSES - 1;

    return MOTOR_TEST_START_SPEED_PPS + (speed_range_pps * pulse_index) / ramp_intervals;
}

static bool motor_bringup_step_pulse(uint32_t speed_pps)
{
    if (speed_pps == 0) {
        ESP_LOGE(TAG, "invalid zero motor STEP speed");
        return false;
    }

    const uint32_t period_us = 1000000U / speed_pps;
    if (period_us <= MOTOR_TEST_STEP_HIGH_US) {
        ESP_LOGE(TAG, "motor STEP period is shorter than its high pulse");
        return false;
    }
    const uint32_t low_us = period_us - MOTOR_TEST_STEP_HIGH_US;

    esp_err_t err = gpio_set_level(MOTOR_STEP_GPIO, 1);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "failed to set STEP high: %s", esp_err_to_name(err));
        return false;
    }

    esp_rom_delay_us(MOTOR_TEST_STEP_HIGH_US);

    err = gpio_set_level(MOTOR_STEP_GPIO, 0);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "failed to set STEP low: %s", esp_err_to_name(err));
        return false;
    }

    esp_rom_delay_us(low_us);
    return true;
}

static bool motor_bringup_step_profile(void)
{
    for (uint32_t pulse = 0; pulse < MOTOR_TEST_ACCEL_PULSES; ++pulse) {
        if (!motor_bringup_step_pulse(motor_bringup_ramp_speed_pps(pulse))) {
            return false;
        }
    }

    for (uint32_t pulse = 0; pulse < MOTOR_TEST_CRUISE_PULSES; ++pulse) {
        if (!motor_bringup_step_pulse(MOTOR_TEST_MAX_SPEED_PPS)) {
            return false;
        }
    }

    for (uint32_t pulse = 0; pulse < MOTOR_TEST_DECEL_PULSES; ++pulse) {
        const uint32_t mirrored_index = MOTOR_TEST_ACCEL_PULSES - 1 - pulse;
        if (!motor_bringup_step_pulse(motor_bringup_ramp_speed_pps(mirrored_index))) {
            return false;
        }
    }

    return true;
}

static bool motor_bringup_disable(void)
{
    const esp_err_t step_err = gpio_set_level(MOTOR_STEP_GPIO, 0);
    const esp_err_t en_err = gpio_set_level(MOTOR_EN_GPIO, 1);
    if (step_err != ESP_OK || en_err != ESP_OK) {
        ESP_LOGE(TAG, "failed to confirm safe motor outputs (STEP=%s, EN=%s)",
                 esp_err_to_name(step_err), esp_err_to_name(en_err));
        return false;
    }

    return true;
}

static void motor_bringup_run_once(void)
{
    for (int remaining_seconds = 10; remaining_seconds > 0; remaining_seconds -= 2) {
        ESP_LOGW(TAG,
                 "Motor bring-up starts in %d seconds; keep wiring unchanged and enable 24V only when ready",
                 remaining_seconds);
        vTaskDelay(pdMS_TO_TICKS(2000));
    }

    if (gpio_set_level(MOTOR_STEP_GPIO, 0) != ESP_OK ||
        gpio_set_level(MOTOR_DIR_GPIO, 0) != ESP_OK ||
        gpio_set_level(MOTOR_EN_GPIO, 0) != ESP_OK) {
        ESP_LOGE(TAG, "failed to start motor bring-up sequence");
        motor_bringup_disable();
        return;
    }

    vTaskDelay(pdMS_TO_TICKS(500));
    ESP_LOGI(TAG, "motor profile forward (1/16): 160 -> 500 -> 160 pps");
    if (!motor_bringup_step_profile()) {
        motor_bringup_disable();
        return;
    }

    vTaskDelay(pdMS_TO_TICKS(1000));
    if (gpio_set_level(MOTOR_DIR_GPIO, 1) != ESP_OK) {
        ESP_LOGE(TAG, "failed to set motor DIR high");
        motor_bringup_disable();
        return;
    }

    vTaskDelay(pdMS_TO_TICKS(10));
    ESP_LOGI(TAG, "motor profile reverse (1/16): 160 -> 500 -> 160 pps");
    if (!motor_bringup_step_profile()) {
        motor_bringup_disable();
        return;
    }

    vTaskDelay(pdMS_TO_TICKS(1000));
    if (motor_bringup_disable()) {
        ESP_LOGI(TAG, "Motor bring-up sequence complete; driver disabled");
    }
}

void app_main(void)
{
    const bool motor_gpio_ready = motor_bringup_gpio_init();

    ESP_LOGI(TAG, "Character Dock firmware starting");
    ESP_LOGI(TAG, "target %s", CONFIG_IDF_TARGET);
    ESP_LOGI(TAG, "firmware version %s", FIRMWARE_VERSION);

    if (!motor_gpio_ready) {
        ESP_LOGE(TAG, "motor bring-up skipped because GPIO initialization failed");
    }

    serial_transport_init();
    protocol_init(FIRMWARE_VERSION);
    status_reporter_init();

    if (motor_gpio_ready) {
        motor_bringup_run_once();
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
