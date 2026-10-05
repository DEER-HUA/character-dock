#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define PROTOCOL_MAX_JSON_LENGTH 512
#define PROTOCOL_BUFFER_SIZE (PROTOCOL_MAX_JSON_LENGTH + 1)
#define PROTOCOL_MAX_MOTION_ID_LENGTH 32
#define PROTOCOL_SEQ_MAX 2147483647

typedef enum {
    PROTOCOL_ACCEPTED,
    PROTOCOL_REJECT_BUSY,
    PROTOCOL_REJECT_POSITION_UNKNOWN,
    PROTOCOL_REJECT_UNREPRESENTABLE,
    PROTOCOL_REJECT_DEVICE_FAULT,
} protocol_accept_result_t;

// A fully validated yaw-only request. duration_ms is a budget, not a trajectory time.
typedef struct {
    int seq;
    char motion_id[PROTOCOL_MAX_MOTION_ID_LENGTH + 1];
    double target_deg;
    double speed_dps;
    bool has_duration_ms;
    int duration_ms;
} protocol_yaw_motion_t;

// Tickets are internal ownership tokens, never serialized on the wire.
typedef protocol_accept_result_t (*protocol_motion_handler_t)(const protocol_yaw_motion_t *motion,
                                                              uint64_t *ticket, void *context);
typedef protocol_accept_result_t (*protocol_stop_handler_t)(uint64_t *ticket, void *context);
typedef void (*protocol_reply_handler_t)(uint64_t ticket, bool sent, void *context);
typedef bool (*protocol_output_handler_t)(const char *line, void *context);

typedef enum { PROTOCOL_MOTION_COMPLETED, PROTOCOL_MOTION_STOPPED, PROTOCOL_MOTION_FAILED } protocol_motion_outcome_t;
typedef enum { PROTOCOL_FAILURE_NONE, PROTOCOL_FAILURE_EXECUTION_TIMEOUT, PROTOCOL_FAILURE_DEVICE_FAULT } protocol_failure_t;
typedef struct {
    int seq;
    char motion_id[PROTOCOL_MAX_MOTION_ID_LENGTH + 1];
    protocol_motion_outcome_t outcome;
    bool position_valid;
    protocol_failure_t failure;
} protocol_motion_result_t;

void protocol_init(const char *firmware_version);
// Configure once before handling requests; acceptance does not mean motion completion.
void protocol_set_output_handler(protocol_output_handler_t handler, void *context);
void protocol_set_stop_handler(protocol_stop_handler_t handler, protocol_reply_handler_t replied, void *context);
void protocol_set_motion_handler(protocol_motion_handler_t handler, protocol_reply_handler_t replied, void *context);
// Reserve, emit the complete response, then report TX success to the owner.
bool protocol_handle_line(const char *line);
bool protocol_send_motion_result(const protocol_motion_result_t *result);
bool protocol_send_error(bool has_seq, int seq, const char *code, const char *message);
bool protocol_build_error_response(bool has_seq,
                                   int seq,
                                   const char *code,
                                   const char *message,
                                   char *response,
                                   size_t response_size);
bool protocol_is_valid_motion_id(const char *motion_id);
