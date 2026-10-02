#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_log.h"
#include "sdkconfig.h"

#include "motion_controller.h"
#include "protocol.h"
#include "serial_transport.h"
#include "status_reporter.h"

#define FIRMWARE_VERSION "0.1.0"
#define MOTOR_STEP_GPIO GPIO_NUM_4
#define MOTOR_DIR_GPIO GPIO_NUM_5
#define MOTOR_EN_GPIO GPIO_NUM_6

static const char *TAG = "character_dock";

void app_main(void)
{
    const stepper_executor_config_t yaw_config = {
        .step_gpio = MOTOR_STEP_GPIO,
        .dir_gpio = MOTOR_DIR_GPIO,
        .en_gpio = MOTOR_EN_GPIO,
        .max_pulses = MOTION_CONTROLLER_MAX_PULSES,
    };
    // EN HIGH / STEP LOW at initialization. No automatic movement/restart harness.
    const esp_err_t motor_err = motion_controller_init(&yaw_config);

    ESP_LOGI(TAG, "Character Dock firmware starting");
    ESP_LOGI(TAG, "target %s", CONFIG_IDF_TARGET);
    ESP_LOGI(TAG, "firmware version %s", FIRMWARE_VERSION);

    serial_transport_init();
    protocol_init(FIRMWARE_VERSION);
    status_reporter_init();
    if (motor_err == ESP_OK) {
        protocol_set_motion_handler(motion_controller_request_yaw, NULL);
        protocol_set_stop_handler(motion_controller_request_stop, NULL);
    } else {
        ESP_LOGE(TAG, "yaw controller unavailable: %s; no motion acceptance", esp_err_to_name(motor_err));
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
        } else if (read_result == SERIAL_TRANSPORT_READ_INVALID_FRAME) {
            if (protocol_build_error_response(false, 0, "invalid_json",
                                              "frame contains a raw NUL byte",
                                              response, sizeof(response))) {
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
