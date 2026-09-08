#pragma once

#include <stdbool.h>
#include <stddef.h>
#include "freertos/FreeRTOS.h"

#define SERIAL_TRANSPORT_MAX_LINE_LENGTH 256

void serial_transport_init(void);
bool serial_transport_read_line(char *buffer, size_t buffer_size, TickType_t timeout_ticks);
void serial_transport_write_line(const char *line);
