// Two real host threads deliberately yield inside UART writes to expose frame interleave.
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "driver/uart.h"
#include "freertos/semphr.h"
#include "protocol.h"
#include "serial_transport.h"
#include "esp_log.h"
#undef vsnprintf
int host_vsnprintf(char *buffer, size_t capacity, const char *format, va_list args)
{
#ifdef _WIN32
    // TinyCC's legacy MSVCRT reports -1 on truncation; model newlib's ISO C99 contract.
    va_list copy; va_copy(copy, args);
    const int required = _vscprintf(format, copy); va_end(copy);
    if (required < 0 || !capacity) return required;
    va_copy(copy, args);
    const int actual = _vsnprintf(buffer, capacity, format, copy); va_end(copy);
    buffer[capacity - 1] = '\0';
    return actual < 0 && (size_t)required < capacity ? -1 : required;
#else
    return vsnprintf(buffer, capacity, format, args);
#endif
}
static vprintf_like_t runtime_log_sink;
vprintf_like_t esp_log_set_vprintf(vprintf_like_t sink)
{ vprintf_like_t old = runtime_log_sink; runtime_log_sink = sink; return old; }
static int runtime_log(const char *format, ...)
{
    va_list args; va_start(args, format);
    const int result = runtime_log_sink(format, args);
    va_end(args); return result;
}
#ifdef _WIN32
#include <windows.h>
static HANDLE gate;
SemaphoreHandle_t xSemaphoreCreateMutex(void) { return CreateMutex(NULL, FALSE, NULL); }
BaseType_t xSemaphoreTake(SemaphoreHandle_t mutex, TickType_t ticks)
{ assert(ticks == portMAX_DELAY); return WaitForSingleObject(mutex, INFINITE) == WAIT_OBJECT_0; }
BaseType_t xSemaphoreGive(SemaphoreHandle_t mutex) { return ReleaseMutex(mutex); }
static void yield(void) { Sleep(0); }
#else
#include <pthread.h>
#include <sched.h>
#include <stdatomic.h>
static atomic_bool gate;
SemaphoreHandle_t xSemaphoreCreateMutex(void)
{
    pthread_mutex_t *mutex = malloc(sizeof(*mutex));
    assert(mutex && !pthread_mutex_init(mutex, NULL)); return mutex;
}
BaseType_t xSemaphoreTake(SemaphoreHandle_t mutex, TickType_t ticks)
{ assert(ticks == portMAX_DELAY); return pthread_mutex_lock(mutex) == 0; }
BaseType_t xSemaphoreGive(SemaphoreHandle_t mutex) { return pthread_mutex_unlock(mutex) == 0; }
static void yield(void) { sched_yield(); }
#endif
static char wire[524288];
static size_t offset;
static int calls;
static bool log_test;
int uart_driver_install(int p, int a, int b, int c, void *d, int e)
{ (void)p; (void)a; (void)b; (void)c; (void)d; (void)e; return 0; }
int uart_param_config(int p, const uart_config_t *c) { (void)p; (void)c; return 0; }
int uart_read_bytes(int p, void *b, unsigned int n, TickType_t t)
{ (void)p; (void)b; (void)n; (void)t; return 0; }
int uart_write_bytes(int p, const void *bytes, size_t n)
{
    (void)p;
    assert(n <= 4096 && ((const char *)bytes)[n - 1] == '\n');
    ++calls;
    for (size_t i = 0; i < n; ++i) {
        assert(offset < sizeof(wire));
        wire[offset++] = ((const char *)bytes)[i];
        yield();
    }
    return (int)n;
}
static bool output(const char *line, void *context) { (void)context; return serial_transport_write_line(line); }
static protocol_accept_result_t accepted(const protocol_yaw_motion_t *request, uint64_t *ticket, void *context)
{ (void)request; (void)context; *ticket = 0; return PROTOCOL_ACCEPTED; }

#ifdef _WIN32
static DWORD WINAPI sender(void *arg)
#else
static void *sender(void *arg)
#endif
{
    const bool worker = arg != NULL;
    const bool logger = arg == &runtime_log_sink;
#ifdef _WIN32
    assert(WaitForSingleObject(gate, INFINITE) == WAIT_OBJECT_0);
#else
    while (!atomic_load(&gate)) yield();
#endif
    for (int i = 0; i < (log_test ? 200 : 60); ++i) {
        if (logger) {
            // Both stack and allocated formatting paths, each larger than a UART FIFO.
            assert(runtime_log("LOG[%d] %0600d END\n", i, i) > 600);
            assert(runtime_log("LOG[%d] short END\n", i) > 0);
        } else if (worker) {
            const protocol_motion_result_t result = { .seq = i, .motion_id = "concurrent",
                .outcome = PROTOCOL_MOTION_COMPLETED, .position_valid = true };
            assert(protocol_send_motion_result(&result));
        } else if (i % 3 == 0) {
            assert(protocol_handle_line("{\"type\":\"ping\",\"seq\":1}"));
        } else if (i % 3 == 1) {
            assert(protocol_send_error(true, i, "busy", "motion is active"));
        } else {
            assert(protocol_handle_line("{\"type\":\"motion\",\"seq\":2,\"motion_id\":\"ack_test\",\"axes\":{\"yaw\":{\"target_deg\":45,\"speed_dps\":18}}}"));
        }
    }
    return 0;
}
int main(int argc, char **argv)
{
    assert(argc == 2);
    serial_transport_init(); protocol_init("0.1.0"); protocol_set_output_handler(output, NULL);
    protocol_set_motion_handler(accepted, NULL, NULL);
    if (strcmp(argv[1], "limits") == 0) {
        char body[514]; memset(body, 'x', 512); body[512] = '\0';
        assert(serial_transport_write_line(body) && offset == 513 && calls == 1);
        body[512] = 'x'; body[513] = '\0';
        assert(!serial_transport_write_line(body));
        assert(!serial_transport_write_line("bad\nframe") && !serial_transport_write_line("bad\rframe"));
        assert(!serial_transport_write_line("") && !serial_transport_write_line(NULL));
        assert(offset == 513 && calls == 1); puts("OK"); return 0;
    }
    log_test = strcmp(argv[1], "logs") == 0;
#ifdef _WIN32
    gate = CreateEvent(NULL, TRUE, FALSE, NULL); assert(gate);
    HANDLE threads[3] = {CreateThread(NULL, 0, sender, NULL, 0, NULL), CreateThread(NULL, 0, sender, &gate, 0, NULL), NULL};
    if (log_test) threads[2] = CreateThread(NULL, 0, sender, &runtime_log_sink, 0, NULL);
    assert(threads[0] && threads[1] && (!log_test || threads[2]) && SetEvent(gate));
    const int count = log_test ? 3 : 2;
    assert(WaitForMultipleObjects(count, threads, TRUE, INFINITE) == WAIT_OBJECT_0);
    for (int i = 0; i < count; ++i) CloseHandle(threads[i]);
    CloseHandle(gate);
#else
    pthread_t threads[3];
    assert(!pthread_create(&threads[0], NULL, sender, NULL));
    assert(!pthread_create(&threads[1], NULL, sender, &gate));
    if (log_test) assert(!pthread_create(&threads[2], NULL, sender, &runtime_log_sink));
    atomic_store(&gate, true);
    assert(!pthread_join(threads[0], NULL) && !pthread_join(threads[1], NULL));
    if (log_test) assert(!pthread_join(threads[2], NULL));
#endif
    assert(calls == (log_test ? 800 : 120)); assert(fwrite(wire, 1, offset, stdout) == offset);
    return 0;
}
