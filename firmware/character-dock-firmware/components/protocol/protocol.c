#include "protocol.h"

#include <stdio.h>
#include <string.h>
#include "cJSON.h"
#include "esp_log.h"

static const char *TAG = "protocol";
static const char *s_firmware_version = "0.1.0";

static bool protocol_build_pong(int seq, char *response, size_t response_size)
{
    if (response == NULL || response_size == 0) {
        return false;
    }

    const int written = snprintf(response,
                                 response_size,
                                 "{\"type\":\"pong\",\"seq\":%d,\"device\":\"character_dock\",\"fw_version\":\"%s\"}",
                                 seq,
                                 s_firmware_version);
    return written > 0 && (size_t)written < response_size;
}

void protocol_init(const char *firmware_version)
{
    if (firmware_version != NULL) {
        s_firmware_version = firmware_version;
    }

    ESP_LOGI(TAG, "protocol initialized");
}

bool protocol_build_response(const char *line, char *response, size_t response_size)
{
    if (line == NULL || line[0] == '\0') {
        return false;
    }

    if (response == NULL || response_size == 0) {
        ESP_LOGW(TAG, "response buffer is not available");
        return false;
    }

    ESP_LOGI(TAG, "rx: %s", line);

    cJSON *root = cJSON_Parse(line);
    if (root == NULL) {
        ESP_LOGW(TAG, "invalid json");
        return false;
    }

    const cJSON *type = cJSON_GetObjectItemCaseSensitive(root, "type");
    const cJSON *seq = cJSON_GetObjectItemCaseSensitive(root, "seq");

    if (!cJSON_IsString(type) || type->valuestring == NULL) {
        ESP_LOGW(TAG, "missing or invalid type");
        cJSON_Delete(root);
        return false;
    }

    if (!cJSON_IsNumber(seq)) {
        ESP_LOGW(TAG, "missing or invalid seq");
        cJSON_Delete(root);
        return false;
    }

    if (strcmp(type->valuestring, "ping") == 0) {
        const bool ok = protocol_build_pong(seq->valueint, response, response_size);
        cJSON_Delete(root);
        return ok;
    }

    ESP_LOGW(TAG, "unsupported command type: %s", type->valuestring);
    cJSON_Delete(root);
    return false;
}
