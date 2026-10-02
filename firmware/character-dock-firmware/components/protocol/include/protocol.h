#pragma once

#include <stdbool.h>
#include <stddef.h>

#define PROTOCOL_MAX_JSON_LENGTH 512
#define PROTOCOL_BUFFER_SIZE (PROTOCOL_MAX_JSON_LENGTH + 1)
#define PROTOCOL_MAX_MOTION_ID_LENGTH 32
#define PROTOCOL_SEQ_MAX 2147483647

typedef bool (*protocol_stop_handler_t)(void *context);

// A fully validated yaw-only request. duration_ms is a budget, not a trajectory time.
typedef struct {
    char motion_id[PROTOCOL_MAX_MOTION_ID_LENGTH + 1];
    double target_deg;
    double speed_dps;
    bool has_duration_ms;
    int duration_ms;
} protocol_yaw_motion_t;

typedef bool (*protocol_motion_handler_t)(const protocol_yaw_motion_t *motion, void *context);

void protocol_init(const char *firmware_version);
// Configure once before handling requests; acceptance does not mean motion completion.
void protocol_set_stop_handler(protocol_stop_handler_t handler, void *context);
void protocol_set_motion_handler(protocol_motion_handler_t handler, void *context);
bool protocol_build_response(const char *line, char *response, size_t response_size);
bool protocol_build_error_response(bool has_seq,
                                   int seq,
                                   const char *code,
                                   const char *message,
                                   char *response,
                                   size_t response_size);
bool protocol_is_valid_motion_id(const char *motion_id);
