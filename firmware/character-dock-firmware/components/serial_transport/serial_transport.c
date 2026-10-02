#include "serial_transport.h"

#include <string.h>
#include "driver/uart.h"
#include "esp_log.h"

#define SERIAL_TRANSPORT_UART_NUM UART_NUM_0
#define SERIAL_TRANSPORT_BAUD_RATE 115200
#define SERIAL_TRANSPORT_RX_BUFFER_SIZE 1024
#define SERIAL_TRANSPORT_TX_BUFFER_SIZE 1024

static const char *TAG = "serial_transport";

void serial_transport_init(void)
{
    const uart_config_t uart_config = {
        .baud_rate = SERIAL_TRANSPORT_BAUD_RATE,
        .data_bits = UART_DATA_8_BITS,
        .parity = UART_PARITY_DISABLE,
        .stop_bits = UART_STOP_BITS_1,
        .flow_ctrl = UART_HW_FLOWCTRL_DISABLE,
        .source_clk = UART_SCLK_DEFAULT,
    };

    ESP_ERROR_CHECK(uart_driver_install(
        SERIAL_TRANSPORT_UART_NUM,
        SERIAL_TRANSPORT_RX_BUFFER_SIZE,
        SERIAL_TRANSPORT_TX_BUFFER_SIZE,
        0,
        NULL,
        0));
    ESP_ERROR_CHECK(uart_param_config(SERIAL_TRANSPORT_UART_NUM, &uart_config));

    ESP_LOGI(TAG, "serial transport initialized at %d baud", SERIAL_TRANSPORT_BAUD_RATE);
}

serial_transport_read_result_t serial_transport_read_line(char *buffer, size_t buffer_size, TickType_t timeout_ticks)
{
    // One extra raw byte permits a 512-byte body followed by CRLF.
    // This raw buffer is not treated as a C string.
    static char line_buffer[SERIAL_TRANSPORT_LINE_BUFFER_SIZE];
    static size_t line_length = 0;
    static bool line_overflowed = false;
    static bool line_has_nul = false;

    if (buffer == NULL || buffer_size < SERIAL_TRANSPORT_LINE_BUFFER_SIZE) {
        return SERIAL_TRANSPORT_READ_ERROR;
    }

    uint8_t byte = 0;
    const int read_count = uart_read_bytes(SERIAL_TRANSPORT_UART_NUM, &byte, 1, timeout_ticks);
    if (read_count < 0) {
        return SERIAL_TRANSPORT_READ_ERROR;
    }

    if (read_count == 0) {
        return SERIAL_TRANSPORT_READ_NONE;
    }

    if (byte == '\n') {
        const size_t body_length = line_length -
            (line_length > 0 && line_buffer[line_length - 1] == '\r' ? 1 : 0);
        serial_transport_read_result_t result = SERIAL_TRANSPORT_READ_IN_PROGRESS;
        if (line_overflowed || body_length > SERIAL_TRANSPORT_MAX_JSON_LENGTH) {
            ESP_LOGW(TAG, "incoming line exceeded %d bytes and was dropped", SERIAL_TRANSPORT_MAX_JSON_LENGTH);
            result = SERIAL_TRANSPORT_READ_LINE_TOO_LARGE;
        } else if (line_has_nul) {
            result = SERIAL_TRANSPORT_READ_INVALID_FRAME;
        } else if (body_length > 0) {
            memcpy(buffer, line_buffer, body_length);
            buffer[body_length] = '\0';
            result = SERIAL_TRANSPORT_READ_LINE;
        }
        line_length = 0;
        line_overflowed = false;
        line_has_nul = false;
        if (result != SERIAL_TRANSPORT_READ_LINE) buffer[0] = '\0';
        return result;
    }

    // Keep the whole frame invalid until LF; never parse a prefix around NUL.
    if (byte == '\0') line_has_nul = true;
    if (line_overflowed) {
        return SERIAL_TRANSPORT_READ_IN_PROGRESS;
    }

    if (line_length < sizeof(line_buffer)) {
        line_buffer[line_length++] = (char)byte;
    } else {
        line_overflowed = true;
    }

    return SERIAL_TRANSPORT_READ_IN_PROGRESS;
}

void serial_transport_write_line(const char *line)
{
    if (line == NULL) {
        return;
    }

    uart_write_bytes(SERIAL_TRANSPORT_UART_NUM, line, strlen(line));
    uart_write_bytes(SERIAL_TRANSPORT_UART_NUM, "\n", 1);
}
