#include "protocol.h"

#include <math.h>
#include <stdio.h>
#include <string.h>
#include "cJSON.h"
#include "esp_log.h"

static const char *TAG = "protocol";
static const char *s_firmware_version = "0.1.0";
static protocol_stop_handler_t s_stop_handler;
static void *s_stop_context;

void protocol_set_stop_handler(protocol_stop_handler_t handler, void *context)
{
    s_stop_handler = handler;
    s_stop_context = context;
}

static bool protocol_is_integer_number(const cJSON *item)
{
    if (!cJSON_IsNumber(item) || !isfinite(item->valuedouble)) {
        return false;
    }

    return floor(item->valuedouble) == item->valuedouble;
}

static const cJSON *protocol_get_seq_item(const cJSON *root)
{
    return cJSON_GetObjectItemCaseSensitive(root, "seq");
}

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

bool protocol_build_error_response(bool has_seq,
                                   int seq,
                                   const char *code,
                                   const char *message,
                                   char *response,
                                   size_t response_size)
{
    if (response == NULL || response_size == 0 || code == NULL || message == NULL) {
        return false;
    }

    int written = 0;

    if (has_seq) {
        written = snprintf(response,
                           response_size,
                           "{\"type\":\"error\",\"seq\":%d,\"code\":\"%s\",\"message\":\"%s\"}",
                           seq,
                           code,
                           message);
    } else {
        written = snprintf(response,
                           response_size,
                           "{\"type\":\"error\",\"seq\":null,\"code\":\"%s\",\"message\":\"%s\"}",
                           code,
                           message);
    }

    return written > 0 && (size_t)written < response_size;
}

bool protocol_is_valid_motion_id(const char *motion_id)
{
    if (motion_id == NULL || motion_id[0] == '\0') {
        return false;
    }

    size_t length = 0;

    for (const char *cursor = motion_id; *cursor != '\0'; cursor++) {
        const char ch = *cursor;
        const bool allowed = (ch >= 'A' && ch <= 'Z') ||
                             (ch >= 'a' && ch <= 'z') ||
                             (ch >= '0' && ch <= '9') ||
                             ch == '_' ||
                             ch == '-' ||
                             ch == '.';

        if (!allowed) {
            return false;
        }

        length++;

        if (length > PROTOCOL_MAX_MOTION_ID_LENGTH) {
            return false;
        }
    }

    return true;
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

    if (strlen(line) > PROTOCOL_MAX_JSON_LENGTH) {
        ESP_LOGW(TAG, "json message exceeds %d bytes", PROTOCOL_MAX_JSON_LENGTH);
        return protocol_build_error_response(false,
                                             0,
                                             "message_too_large",
                                             "json message exceeds 512 bytes",
                                             response,
                                             response_size);
    }

    cJSON *root = cJSON_ParseWithOpts(line, NULL, true);
    if (root == NULL) {
        ESP_LOGW(TAG, "invalid json");
        return protocol_build_error_response(false, 0, "invalid_json", "failed to parse json", response, response_size);
    }

    if (!cJSON_IsObject(root)) {
        ESP_LOGW(TAG, "json root is not an object");
        const bool ok = protocol_build_error_response(false,
                                                      0,
                                                      "invalid_json",
                                                      "json root must be an object",
                                                      response,
                                                      response_size);
        cJSON_Delete(root);
        return ok;
    }

    const cJSON *type = cJSON_GetObjectItemCaseSensitive(root, "type");
    int seq = 0;
    const cJSON *seq_item = protocol_get_seq_item(root);
    const bool has_seq = protocol_is_integer_number(seq_item) &&
                         seq_item->valuedouble >= 0 &&
                         seq_item->valuedouble <= PROTOCOL_SEQ_MAX;

    if (has_seq) {
        seq = seq_item->valueint;
    }

    if (!cJSON_IsString(type) || type->valuestring == NULL) {
        ESP_LOGW(TAG, "missing or invalid type");
        const bool ok = protocol_build_error_response(has_seq,
                                                      seq,
                                                      "missing_field",
                                                      "type is required",
                                                      response,
                                                      response_size);
        cJSON_Delete(root);
        return ok;
    }

    if (seq_item == NULL) {
        ESP_LOGW(TAG, "missing seq");
        const bool ok = protocol_build_error_response(false,
                                                      0,
                                                      "missing_field",
                                                      "seq is required",
                                                      response,
                                                      response_size);
        cJSON_Delete(root);
        return ok;
    }

    if (!protocol_is_integer_number(seq_item)) {
        ESP_LOGW(TAG, "invalid seq");
        const bool ok = protocol_build_error_response(false,
                                                      0,
                                                      "invalid_field",
                                                      "seq must be an integer",
                                                      response,
                                                      response_size);
        cJSON_Delete(root);
        return ok;
    }

    if (seq_item->valuedouble < 0 || seq_item->valuedouble > PROTOCOL_SEQ_MAX) {
        ESP_LOGW(TAG, "seq out of range");
        const bool ok = protocol_build_error_response(false,
                                                      0,
                                                      "out_of_range",
                                                      "seq is out of range",
                                                      response,
                                                      response_size);
        cJSON_Delete(root);
        return ok;
    }

    if (strcmp(type->valuestring, "ping") == 0) {
        const bool ok = protocol_build_pong(seq, response, response_size);
        cJSON_Delete(root);
        return ok;
    }

    if (strcmp(type->valuestring, "stop") == 0 && s_stop_handler != NULL) {
        // Prepare the response before invoking the controller acceptance hook.
        const int written = snprintf(response, response_size,
                                     "{\"type\":\"ack\",\"seq\":%d,\"request_type\":\"stop\"}", seq);
        if (written <= 0 || (size_t)written >= response_size) {
            cJSON_Delete(root);
            return false;
        }
        const bool accepted = s_stop_handler(s_stop_context);
        cJSON_Delete(root);
        if (!accepted) {
            return protocol_build_error_response(true, seq, "unknown_type",
                                                 "stop controller is unavailable", response, response_size);
        }
        return true;
    }

    ESP_LOGW(TAG, "unsupported command type: %s", type->valuestring);
    const bool ok = protocol_build_error_response(true,
                                                  seq,
                                                  "unknown_type",
                                                  "message type is not supported",
                                                  response,
                                                  response_size);
    cJSON_Delete(root);
    return ok;
}
