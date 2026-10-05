// Host-only UART shim and acceptance counters. No controller/GPIO/RMT is linked.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "driver/uart.h"
#include "json_lexical.h"
#include "protocol.h"
#include "serial_transport.h"
#include "freertos/semphr.h"
#include "esp_log.h"

vprintf_like_t esp_log_set_vprintf(vprintf_like_t sink) { (void)sink; return NULL; }

static const unsigned char *rx;
static size_t rx_length;
static size_t rx_offset;
static int motion_calls;
static int stop_calls;
static char captured_response[PROTOCOL_BUFFER_SIZE];
static int tx_locked;

SemaphoreHandle_t xSemaphoreCreateMutex(void) { return &tx_locked; }
BaseType_t xSemaphoreTake(SemaphoreHandle_t mutex, TickType_t ticks)
{
    (void)ticks;
    if (*(int *)mutex) abort();
    *(int *)mutex = 1;
    return pdTRUE;
}
BaseType_t xSemaphoreGive(SemaphoreHandle_t mutex) { *(int *)mutex = 0; return pdTRUE; }

static bool capture_response(const char *line, void *context)
{
    (void)context;
    strcpy(captured_response, line);
    return serial_transport_write_line(line);
}

int uart_driver_install(int port, int in, int out, int events, void *queue, int flags)
{
    (void)port; (void)in; (void)out; (void)events; (void)queue; (void)flags;
    return 0;
}

int uart_param_config(int port, const uart_config_t *config)
{
    (void)port; (void)config;
    return 0;
}

int uart_read_bytes(int port, void *buffer, unsigned int length, TickType_t ticks)
{
    (void)port; (void)length; (void)ticks;
    if (rx_offset == rx_length) return 0;
    *(unsigned char *)buffer = rx[rx_offset++];
    return 1;
}

int uart_write_bytes(int port, const void *buffer, size_t length)
{
    (void)port; (void)buffer;
    return (int)length;
}

static protocol_accept_result_t accept_motion(const protocol_yaw_motion_t *request, uint64_t *ticket, void *context)
{
    (void)request; (void)context;
    *ticket = 0;
    ++motion_calls;
    return PROTOCOL_ACCEPTED;
}

static protocol_accept_result_t accept_stop(uint64_t *ticket, void *context)
{
    (void)context;
    *ticket = 0;
    ++stop_calls;
    return PROTOCOL_ACCEPTED;
}

static void print_result(serial_transport_read_result_t status, const char *line)
{
    captured_response[0] = '\0';
    bool has_response = false;
    motion_calls = 0;
    stop_calls = 0;
    // Same dispatch as app_main, using the real protocol implementation.
    if (status == SERIAL_TRANSPORT_READ_LINE) {
        has_response = protocol_handle_line(line);
    } else if (status == SERIAL_TRANSPORT_READ_LINE_TOO_LARGE) {
        has_response = protocol_send_error(false, 0, "message_too_large", "json message exceeds 512 bytes");
    } else if (status == SERIAL_TRANSPORT_READ_INVALID_FRAME) {
        has_response = protocol_send_error(false, 0, "invalid_json", "frame contains a raw NUL byte");
    }
    printf("{\"status\":%d,\"motion_calls\":%d,\"stop_calls\":%d,\"line_hex\":\"",
           (int)status, motion_calls, stop_calls);
    for (const unsigned char *p = (const unsigned char *)line; *p; ++p) printf("%02x", *p);
    printf("\",\"response\":%s}\n", has_response ? captured_response : "null");
}

static unsigned char hex_digit(char c)
{
    if (c >= '0' && c <= '9') return (unsigned char)(c - '0');
    if (c >= 'a' && c <= 'f') return (unsigned char)(c - 'a' + 10);
    fprintf(stderr, "invalid test hex\n");
    exit(2);
}

int main(void)
{
    char command[8192];
    unsigned char bytes[4096];
    protocol_init("0.1.0");
    protocol_set_output_handler(capture_response, NULL);
    protocol_set_motion_handler(accept_motion, NULL, NULL);
    protocol_set_stop_handler(accept_stop, NULL, NULL);
    serial_transport_init();
    while (fgets(command, sizeof(command), stdin)) {
        char *hex = strchr(command, ' ');
        if (!hex) return 2;
        *hex++ = '\0';
        const size_t hex_length = strcspn(hex, "\r\n");
        if (hex_length % 2 || hex_length / 2 >= sizeof(bytes)) return 2;
        const size_t length = hex_length / 2;
        for (size_t i = 0; i < length; ++i) {
            bytes[i] = (unsigned char)((hex_digit(hex[2 * i]) << 4) | hex_digit(hex[2 * i + 1]));
        }
        bytes[length] = '\0';
        if (strcmp(command, "lex") == 0) {
            printf("{\"lexical\":%s}\n", json_lexical_validate((const char *)bytes, length) ? "true" : "false");
        } else if (strcmp(command, "frame") == 0) {
            rx = bytes;
            rx_length = length;
            rx_offset = 0;
            while (rx_offset < rx_length) {
                char line[SERIAL_TRANSPORT_LINE_BUFFER_SIZE] = {0};
                const serial_transport_read_result_t status = serial_transport_read_line(line, sizeof(line), 0);
                if (status == SERIAL_TRANSPORT_READ_LINE || status == SERIAL_TRANSPORT_READ_LINE_TOO_LARGE ||
                    status == SERIAL_TRANSPORT_READ_INVALID_FRAME) print_result(status, line);
            }
        } else {
            return 2;
        }
    }
    return 0;
}
