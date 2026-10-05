#pragma once

#include <stdbool.h>
#include <stddef.h>
#include "freertos/FreeRTOS.h"

#define SERIAL_TRANSPORT_MAX_JSON_LENGTH 512
#define SERIAL_TRANSPORT_LINE_BUFFER_SIZE (SERIAL_TRANSPORT_MAX_JSON_LENGTH + 1)

typedef enum {
    SERIAL_TRANSPORT_READ_NONE = 0,
    SERIAL_TRANSPORT_READ_IN_PROGRESS,
    SERIAL_TRANSPORT_READ_LINE,
    SERIAL_TRANSPORT_READ_LINE_TOO_LARGE,
    SERIAL_TRANSPORT_READ_ERROR,
    SERIAL_TRANSPORT_READ_INVALID_FRAME,
} serial_transport_read_result_t;

void serial_transport_init(void);
serial_transport_read_result_t serial_transport_read_line(char *buffer, size_t buffer_size, TickType_t timeout_ticks);
// Serialize each bounded body + LF as one complete UART write; false means TX failed.
bool serial_transport_write_line(const char *line);
