#include "protocol.h"
#include "json_lexical.h"

#include <math.h>
#include <stdio.h>
#include <string.h>
#include "cJSON.h"
#include "esp_log.h"

static const char *TAG = "protocol";
static const char *s_firmware_version = "0.1.0";
static protocol_stop_handler_t s_stop_handler;
static void *s_stop_context;
static protocol_motion_handler_t s_motion_handler;
static void *s_motion_context;

void protocol_set_motion_handler(protocol_motion_handler_t handler, void *context)
{
    s_motion_handler = handler;
    s_motion_context = context;
}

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

static bool protocol_has_duplicate_keys(const cJSON *object)
{
    for (const cJSON *a = object->child; a; a = a->next) {
        for (const cJSON *b = a->next; b; b = b->next) {
            if (a->string && b->string && strcmp(a->string, b->string) == 0) {
                return true;
            }
        }
    }
    return false;
}

static bool protocol_has_nul_escape(const char *line)
{
    // cJSON strings are NUL-terminated; do not accept a truncated identifier or key.
    for (const char *p = line; *p; ++p) {
        if (*p == '\\' && p[1]) {
            if (strncmp(p + 1, "u0000", 5) == 0) {
                return true;
            }
            ++p;
        }
    }
    return false;
}

static const char *protocol_validate_yaw(const cJSON *root, protocol_yaw_motion_t *motion,
                                        const char **message)
{
    const cJSON *id = cJSON_GetObjectItemCaseSensitive(root, "motion_id");
    if (!id) {
        *message = "motion_id is required";
        return "missing_field";
    }
    if (!cJSON_IsString(id) || !protocol_is_valid_motion_id(id->valuestring)) {
        *message = "motion_id must contain 1..32 allowed ASCII characters";
        return "invalid_field";
    }
    const cJSON *axes = cJSON_GetObjectItemCaseSensitive(root, "axes");
    if (!axes) {
        *message = "axes is required";
        return "missing_field";
    }
    if (!cJSON_IsObject(axes) || protocol_has_duplicate_keys(axes)) {
        *message = "axes must be an object with unique keys";
        return "invalid_field";
    }
    if (!axes->child) {
        *message = "axes must contain at least one axis";
        return "missing_field";
    }
    // Inspect every axis before any acceptance hook can change physical state.
    for (const cJSON *axis = axes->child; axis; axis = axis->next) {
        if (!axis->string || strcmp(axis->string, "yaw") != 0) {
            *message = "only yaw is supported in this firmware stage";
            return "unsupported_axis";
        }
    }
    const cJSON *yaw = cJSON_GetObjectItemCaseSensitive(axes, "yaw");
    if (!cJSON_IsObject(yaw) || protocol_has_duplicate_keys(yaw)) {
        *message = "axes.yaw must be an object with unique keys";
        return "invalid_field";
    }
    const cJSON *target = cJSON_GetObjectItemCaseSensitive(yaw, "target_deg");
    const cJSON *speed = cJSON_GetObjectItemCaseSensitive(yaw, "speed_dps");
    if (!target || !speed) {
        *message = "target_deg and speed_dps are required";
        return "missing_field";
    }
    if (!cJSON_IsNumber(target) || !isfinite(target->valuedouble) ||
        !cJSON_IsNumber(speed) || !isfinite(speed->valuedouble)) {
        *message = "target_deg and speed_dps must be finite numbers";
        return "invalid_field";
    }
    if (target->valuedouble < -360 || target->valuedouble > 360 ||
        speed->valuedouble <= 0 || speed->valuedouble > 720) {
        *message = "target_deg or speed_dps is out of range";
        return "out_of_range";
    }
    const cJSON *duration = cJSON_GetObjectItemCaseSensitive(yaw, "duration_ms");
    if (duration && !protocol_is_integer_number(duration)) {
        *message = "duration_ms must be an integer";
        return "invalid_field";
    }
    if (duration && (duration->valuedouble < 1 || duration->valuedouble > 60000)) {
        *message = "duration_ms is out of range";
        return "out_of_range";
    }
    strcpy(motion->motion_id, id->valuestring);
    motion->target_deg = target->valuedouble;
    motion->speed_dps = speed->valuedouble;
    motion->has_duration_ms = duration != NULL;
    motion->duration_ms = duration ? duration->valueint : 0;
    return NULL;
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

    const size_t line_length = strlen(line);
    if (line_length > PROTOCOL_MAX_JSON_LENGTH) {
        ESP_LOGW(TAG, "json message exceeds %d bytes", PROTOCOL_MAX_JSON_LENGTH);
        return protocol_build_error_response(false,
                                             0,
                                             "message_too_large",
                                             "json message exceeds 512 bytes",
                                             response,
                                             response_size);
    }

    if (!json_lexical_validate(line, line_length)) {
        return protocol_build_error_response(false, 0, "invalid_json",
                                             "invalid JSON token syntax", response, response_size);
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

    if (protocol_has_duplicate_keys(root) || protocol_has_nul_escape(line)) {
        const bool ok = protocol_build_error_response(has_seq, seq, "invalid_field",
                                                      "duplicate keys or NUL strings are not allowed",
                                                      response, response_size);
        cJSON_Delete(root);
        return ok;
    }

    if (!cJSON_IsString(type) || type->valuestring == NULL) {
        ESP_LOGW(TAG, "missing or invalid type");
        const bool ok = protocol_build_error_response(has_seq,
                                                      seq,
                                                      type ? "invalid_field" : "missing_field",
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

    if (strcmp(type->valuestring, "motion") == 0) {
        protocol_yaw_motion_t motion = {0};
        const char *message = NULL;
        const char *code = protocol_validate_yaw(root, &motion, &message);
        if (code) {
            const bool ok = protocol_build_error_response(true, seq, code, message,
                                                          response, response_size);
            cJSON_Delete(root);
            return ok;
        }
        // Build the complete ack before acceptance; an undersized buffer must not start motion.
        const int written = snprintf(response, response_size,
                                     "{\"type\":\"ack\",\"seq\":%d,\"request_type\":\"motion\",\"motion_id\":\"%s\"}",
                                     seq, motion.motion_id);
        if (written <= 0 || (size_t)written >= response_size) {
            cJSON_Delete(root);
            return false;
        }
        const bool accepted = s_motion_handler && s_motion_handler(&motion, s_motion_context);
        cJSON_Delete(root);
        if (!accepted) {
            response[0] = '\0';
            // V0.1 has no busy/position-unknown/controller-fault error code.
            ESP_LOGW(TAG, "motion seq=%d not accepted; no protocol response (V0.1 limitation)", seq);
        }
        return accepted;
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
            response[0] = '\0';
            ESP_LOGW(TAG, "stop seq=%d not accepted; controller unavailable", seq);
            return false;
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
