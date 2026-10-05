#include "serial_transport.h"

#include <string.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include "driver/uart.h"
#include "esp_log.h"
#include "freertos/semphr.h"

#define SERIAL_TRANSPORT_UART_NUM UART_NUM_0
#define SERIAL_TRANSPORT_BAUD_RATE 115200
#define SERIAL_TRANSPORT_RX_BUFFER_SIZE 1024
#define SERIAL_TRANSPORT_TX_BUFFER_SIZE 1024

static const char *TAG = "serial_transport";
static SemaphoreHandle_t s_tx_mutex;

static int serial_transport_write(const char *bytes, size_t length)
{
    if (!s_tx_mutex || xSemaphoreTake(s_tx_mutex, portMAX_DELAY) != pdTRUE) return -1;
    const int written = uart_write_bytes(SERIAL_TRANSPORT_UART_NUM, bytes, length);
    xSemaphoreGive(s_tx_mutex);
    return written;
}

static int serial_transport_log_vprintf(const char *format, va_list args)
{
    char local[256];
    va_list copy;
    va_copy(copy, args);
    const int length = vsnprintf(local, sizeof(local), format, copy);
    va_end(copy);
    if (length < 0) return -1;
    if (length == 0) return 0;
    char *text = local;
    if ((size_t)length >= sizeof(local)) {
        text = malloc((size_t)length + 1);
        if (!text) return -1; // Never fall back to ROM console or recursively log a TX failure.
        va_copy(copy, args);
        const int formatted = vsnprintf(text, (size_t)length + 1, format, copy);
        va_end(copy);
        if (formatted != length) { free(text); return -1; }
    }
    const int written = serial_transport_write(text, (size_t)length);
    if (text != local) free(text);
    return written == length ? length : -1;
}

void serial_transport_init(void)
{
    s_tx_mutex = xSemaphoreCreateMutex();
    ESP_ERROR_CHECK(s_tx_mutex ? ESP_OK : ESP_ERR_NO_MEM);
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

    // Runtime logs and complete protocol frames now share the driver TX queue and mutex.
    esp_log_set_vprintf(serial_transport_log_vprintf);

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

bool serial_transport_write_line(const char *line)
{
    if (!line || !s_tx_mutex) return false;
    size_t length = 0;
    while (length <= SERIAL_TRANSPORT_MAX_JSON_LENGTH && line[length]) ++length;
    if (!length || length > SERIAL_TRANSPORT_MAX_JSON_LENGTH ||
        strchr(line, '\n') || strchr(line, '\r')) return false;
    char frame[SERIAL_TRANSPORT_MAX_JSON_LENGTH + 1];
    memcpy(frame, line, length);
    frame[length] = '\n';
    const int written = serial_transport_write(frame, length + 1);
    return written == (int)(length + 1);
}
