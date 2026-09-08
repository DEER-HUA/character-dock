#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_log.h"
#include "sdkconfig.h"

#include "protocol.h"
#include "serial_transport.h"
#include "status_reporter.h"

#define FIRMWARE_VERSION "0.1.0"

static const char *TAG = "character_dock";

void app_main(void)
{
    ESP_LOGI(TAG, "Character Dock firmware starting");
    ESP_LOGI(TAG, "target %s", CONFIG_IDF_TARGET);
    ESP_LOGI(TAG, "firmware version %s", FIRMWARE_VERSION);

    serial_transport_init();
    protocol_init(FIRMWARE_VERSION);
    status_reporter_init();

    while (true) {
        char line[SERIAL_TRANSPORT_MAX_LINE_LENGTH];
        char response[PROTOCOL_MAX_RESPONSE_LENGTH];

        if (serial_transport_read_line(line, sizeof(line), pdMS_TO_TICKS(100))) {
            if (protocol_build_response(line, response, sizeof(response))) {
                serial_transport_write_line(response);
            }
        }

        vTaskDelay(pdMS_TO_TICKS(10));
    }
}
