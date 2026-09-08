#pragma once

#include <stdbool.h>
#include <stddef.h>

#define PROTOCOL_MAX_RESPONSE_LENGTH 256

void protocol_init(const char *firmware_version);
bool protocol_build_response(const char *line, char *response, size_t response_size);
