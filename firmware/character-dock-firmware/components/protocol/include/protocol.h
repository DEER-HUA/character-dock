#pragma once

#include <stdbool.h>
#include <stddef.h>

#define PROTOCOL_MAX_JSON_LENGTH 512
#define PROTOCOL_BUFFER_SIZE (PROTOCOL_MAX_JSON_LENGTH + 1)
#define PROTOCOL_MAX_MOTION_ID_LENGTH 32
#define PROTOCOL_SEQ_MAX 2147483647

void protocol_init(const char *firmware_version);
bool protocol_build_response(const char *line, char *response, size_t response_size);
bool protocol_build_error_response(bool has_seq,
                                   int seq,
                                   const char *code,
                                   const char *message,
                                   char *response,
                                   size_t response_size);
bool protocol_is_valid_motion_id(const char *motion_id);
