#include <assert.h>
#include <math.h>
#include <setjmp.h>
#include <stdarg.h>
#include <stdio.h>
#include <string.h>

#include "yaw_observer.h"
#include "yaw_observer_state.h"
#include "driver/i2c_master.h"
#include "freertos/task.h"

static const char *scenario;
static TaskFunction_t task;
static jmp_buf task_exit;
static unsigned lock_depth, sample_index, stop_after = 1;
static unsigned bus_calls, device_calls, probe_calls, read_calls, bus_deleted, task_calls;
static unsigned diagnostic_logs, health_logs;
static TickType_t ticks;
static yaw_observer_snapshot_t history[42];

void host_enter(portMUX_TYPE *lock) { (void)lock; assert(lock_depth == 0); ++lock_depth; }
void host_exit(portMUX_TYPE *lock) { (void)lock; assert(lock_depth == 1); --lock_depth; }
static void outside_lock(void) { assert(lock_depth == 0); }

void host_log(const char *tag, const char *format, ...)
{
    (void)tag;
    outside_lock();
    yaw_observer_snapshot_t snapshot;
    assert(yaw_observer_get_snapshot(&snapshot));
    if (strstr(format, "yaw=%.2f")) ++diagnostic_logs;
    if (strstr(format, "ready;") || strstr(format, "unavailable:") || strstr(format, "invalid magnet:")) ++health_logs;
}

int64_t esp_timer_get_time(void) { outside_lock(); return (int64_t)ticks * 1000; }
TickType_t xTaskGetTickCount(void) { outside_lock(); return ticks; }

BaseType_t xTaskCreate(TaskFunction_t fn, const char *name, uint32_t stack, void *arg,
                       unsigned int priority, TaskHandle_t *handle)
{
    outside_lock();
    assert(strcmp(name, "yaw_observer") == 0 && stack == 4096 && !arg && !handle);
    assert(priority == tskIDLE_PRIORITY);
    ++task_calls;
    if (strcmp(scenario, "task_fail") == 0) return 0;
    task = fn;
    return pdPASS;
}

static void sample_boundary(TickType_t delay)
{
    outside_lock();
    assert(sample_index < 42);
    const unsigned before = read_calls + probe_calls;
    assert(yaw_observer_get_snapshot(&history[sample_index]));
    assert(read_calls + probe_calls == before);
    if (!history[sample_index].available) assert(delay == 1000);
    else assert(delay == 50);
    ticks += delay;
    if (++sample_index == stop_after) longjmp(task_exit, 1);
}

BaseType_t xTaskDelayUntil(TickType_t *wake, TickType_t delay)
{
    *wake += delay;
    sample_boundary(delay);
    return pdTRUE;
}
void vTaskDelay(TickType_t delay) { sample_boundary(delay); }
void vTaskDelete(TaskHandle_t handle) { outside_lock(); assert(!handle); longjmp(task_exit, 1); }

esp_err_t i2c_new_master_bus(const i2c_master_bus_config_t *config, i2c_master_bus_handle_t *bus)
{
    outside_lock();
    assert(config->i2c_port == -1 && config->sda_io_num == 8 && config->scl_io_num == 9);
    assert(config->clk_source == I2C_CLK_SRC_DEFAULT && config->glitch_ignore_cnt == 7);
    assert(config->flags.enable_internal_pullup);
    ++bus_calls;
    if (strcmp(scenario, "bus_fail") == 0) return ESP_ERR_NO_MEM;
    *bus = (void *)1;
    return ESP_OK;
}

esp_err_t i2c_master_bus_add_device(i2c_master_bus_handle_t bus, const i2c_device_config_t *config,
                                   i2c_master_dev_handle_t *device)
{
    outside_lock();
    assert(bus == (void *)1 && config->device_address == 0x36);
    assert(config->dev_addr_length == I2C_ADDR_BIT_LEN_7 && config->scl_speed_hz == 100000);
    ++device_calls;
    if (strcmp(scenario, "device_fail") == 0) return ESP_ERR_NO_MEM;
    *device = (void *)2;
    return ESP_OK;
}

esp_err_t i2c_master_probe(i2c_master_bus_handle_t bus, uint16_t address, int timeout)
{
    outside_lock();
    assert(bus == (void *)1 && address == 0x36 && timeout == 20);
    ++probe_calls;
    if (strcmp(scenario, "probe_recovery") == 0 && sample_index == 0) return ESP_ERR_TIMEOUT;
    return ESP_OK;
}

esp_err_t i2c_master_transmit_receive(i2c_master_dev_handle_t device, const uint8_t *write,
                                     size_t write_size, uint8_t *read, size_t read_size, int timeout)
{
    outside_lock();
    // These assertions prohibit register data writes and access to any other register.
    assert(device == (void *)2 && write_size == 1 && read_size == 3 && timeout == 20);
    assert(*write == 0x0B || *write == 0x1A);
    ++read_calls;
    if (strcmp(scenario, "read_recovery") == 0 && sample_index == 1 && *write == 0x1A)
        return ESP_ERR_TIMEOUT;
    unsigned raw = 3597;
    if (strcmp(scenario, "read_recovery") == 0) raw = sample_index < 2 ? 1000 : 200 - (sample_index - 2) * 10;
    if (*write == 0x0B) {
        read[0] = 0x67;
        if (strcmp(scenario, "flapping") == 0 && sample_index % 2) read[0] = 0x10;
        read[1] = 0xF0 | (raw >> 8);
        read[2] = raw & 0xFF;
    } else {
        read[0] = 64;
        read[1] = 0xF0 | (2108 >> 8);
        read[2] = 2108 & 0xFF;
    }
    return ESP_OK;
}

esp_err_t i2c_master_bus_rm_device(i2c_master_dev_handle_t device)
{ outside_lock(); assert(device == (void *)2); return ESP_OK; }
esp_err_t i2c_del_master_bus(i2c_master_bus_handle_t bus)
{ outside_lock(); assert(bus == (void *)1); ++bus_deleted; return ESP_OK; }

static void run_task(void)
{
    yaw_observer_init();
    assert(task != NULL);
    if (setjmp(task_exit) == 0) { task(NULL); assert(0); }
    assert(lock_depth == 0);
}

static void good(yaw_observer_state_t *state, uint16_t raw, int64_t now)
{
    const yaw_observer_reading_t reading = { .raw = raw, .status = 0x67, .agc = 64, .magnitude = 2108 };
    yaw_observer_state_update(state, true, &reading, now);
}

static void check_angle(const yaw_observer_state_t *state, double angle)
{ assert(fabs(state->snapshot.canonical_yaw_deg - angle) < 0.000001); }

int main(int argc, char **argv)
{
    assert(argc == 2);
    scenario = argv[1];
    yaw_observer_state_t state;
    yaw_observer_state_init(&state);

    if (strcmp(scenario, "delta_increase") == 0) assert(yaw_observer_raw_delta(100, 110) == 10);
    else if (strcmp(scenario, "delta_decrease") == 0) assert(yaw_observer_raw_delta(110, 100) == -10);
    else if (strcmp(scenario, "wrap_forward") == 0) assert(yaw_observer_raw_delta(4090, 10) == 16);
    else if (strcmp(scenario, "wrap_reverse") == 0) assert(yaw_observer_raw_delta(10, 4090) == -16);
    else if (strcmp(scenario, "delta_bounds") == 0) {
        assert(yaw_observer_raw_delta(0, 2048) == -2048);
        assert(yaw_observer_raw_delta(2048, 0) == -2048);
        assert(yaw_observer_raw_delta(0, 2047) == 2047);
        assert(yaw_observer_raw_delta(0xF064, 0xF06E) == 10);
    } else if (strcmp(scenario, "canonical") == 0) {
        good(&state, 3597, 0); good(&state, 3085, 50000);
        assert(state.accumulated_raw_counts == -512);
        check_angle(&state, 45.0);
    } else if (strcmp(scenario, "multi_wrap") == 0) {
        for (unsigned i = 0; i < 10; ++i) good(&state, (100 + i * 1000) % 4096, i * 50000);
        assert(state.accumulated_raw_counts == 9000 && state.snapshot.sample_counter == 10);
        check_angle(&state, -9000.0 * 360.0 / 4096.0);
        assert(state.snapshot.continuity_valid);
    } else if (strcmp(scenario, "bad_magnet") == 0) {
        const unsigned statuses[] = { 0x00, 0x10, 0x08, 0x28, 0x30 };
        for (unsigned i = 0; i < sizeof(statuses) / sizeof(statuses[0]); ++i) {
            yaw_observer_state_init(&state); good(&state, 1000, 0); good(&state, 900, 50000);
            const yaw_observer_reading_t bad = { .raw = 200, .status = statuses[i], .agc = 99, .magnitude = 10 };
            yaw_observer_state_update(&state, true, &bad, 100000);
            assert(state.accumulated_raw_counts == -100 && state.snapshot.last_good.raw == 900);
            assert(state.snapshot.last_good.agc == 64 && state.snapshot.last_good.magnitude == 2108);
            assert(state.snapshot.available && !state.snapshot.sample_valid && !state.snapshot.continuity_valid);
            assert(state.snapshot.health == YAW_OBSERVER_MAGNET_INVALID && state.snapshot.sample_counter == 2);
        }
    } else if (strcmp(scenario, "bad_read") == 0) {
        good(&state, 1000, 0); good(&state, 900, 50000);
        yaw_observer_state_update(&state, false, NULL, 100000);
        assert(state.accumulated_raw_counts == -100 && state.snapshot.raw == 900);
        assert(state.snapshot.last_good.raw == 900 && state.snapshot.sample_time_us == 50000);
        assert(!state.snapshot.available && !state.snapshot.sample_valid && !state.snapshot.continuity_valid);
        assert(state.snapshot.health == YAW_OBSERVER_READ_ERROR && state.snapshot.sample_counter == 2);
    } else if (strcmp(scenario, "first_valid") == 0) {
        yaw_observer_state_update(&state, false, NULL, 0);
        good(&state, 3990, 50000);
        assert(state.reference_established && state.accumulated_raw_counts == 0);
        assert(state.snapshot.sample_counter == 1 && state.snapshot.sample_time_us == 50000);
        assert(state.snapshot.continuity_valid && state.snapshot.sample_valid);
        check_angle(&state, 0.0);
    } else if (strcmp(scenario, "reanchor") == 0) {
        good(&state, 1000, 0); good(&state, 900, 50000);
        yaw_observer_state_update(&state, false, NULL, 100000);
        good(&state, 3500, 1050000);
        assert(state.accumulated_raw_counts == -100 && state.snapshot.sample_valid);
        assert(!state.snapshot.continuity_valid);
        good(&state, 3460, 1100000);
        assert(state.accumulated_raw_counts == -140 && !state.snapshot.continuity_valid);
    } else if (strcmp(scenario, "long_gap") == 0) {
        good(&state, 1000, 0); good(&state, 600, YAW_OBSERVER_MAX_GAP_US + 1);
        assert(state.accumulated_raw_counts == 0 && !state.snapshot.continuity_valid);
        good(&state, 500, YAW_OBSERVER_MAX_GAP_US + 50001);
        assert(state.accumulated_raw_counts == -100);
    } else if (strcmp(scenario, "snapshot") == 0) {
        yaw_observer_snapshot_t snapshot;
        assert(!yaw_observer_get_snapshot(NULL));
        assert(yaw_observer_get_snapshot(&snapshot) && !snapshot.initialized);
        yaw_observer_init();
        for (unsigned i = 0; i < 100; ++i) assert(yaw_observer_get_snapshot(&snapshot));
        assert(!bus_calls && !read_calls && !probe_calls);
        if (setjmp(task_exit) == 0) task(NULL);
        const unsigned calls = read_calls + probe_calls;
        assert(yaw_observer_get_snapshot(&snapshot));
        snapshot.raw = 0;
        assert(yaw_observer_get_snapshot(&snapshot) && snapshot.raw == 3597);
        assert(read_calls + probe_calls == calls);
        yaw_observer_init(); assert(task_calls == 1);
    } else if (strcmp(scenario, "task_fail") == 0) {
        yaw_observer_init();
        yaw_observer_snapshot_t snapshot;
        assert(yaw_observer_get_snapshot(&snapshot));
        assert(!snapshot.initialized && !snapshot.available && !snapshot.sample_valid);
        assert(snapshot.health == YAW_OBSERVER_INIT_FAILED && !bus_calls && !task);
    } else if (strcmp(scenario, "bus_fail") == 0 || strcmp(scenario, "device_fail") == 0) {
        run_task();
        yaw_observer_snapshot_t snapshot;
        assert(yaw_observer_get_snapshot(&snapshot) && snapshot.health == YAW_OBSERVER_INIT_FAILED);
        assert(!snapshot.initialized && !snapshot.sample_valid && !read_calls);
        assert(bus_deleted == (unsigned)(strcmp(scenario, "device_fail") == 0));
    } else if (strcmp(scenario, "probe_recovery") == 0) {
        stop_after = 2; run_task();
        assert(history[0].initialized && !history[0].available && history[0].sample_counter == 0);
        assert(history[1].sample_valid && history[1].sample_counter == 1 && history[1].canonical_yaw_deg == 0.0);
        assert(history[1].continuity_valid && bus_calls == 1 && probe_calls == 2 && read_calls == 2);
    } else if (strcmp(scenario, "read_recovery") == 0) {
        stop_after = 4; run_task();
        assert(history[0].sample_valid && history[0].raw == 1000);
        assert(!history[1].sample_valid && !history[1].available && history[1].raw == 1000);
        assert(history[1].sample_counter == 1);
        assert(history[2].sample_valid && history[2].raw == 200 && history[2].canonical_yaw_deg == 0.0);
        assert(history[3].raw == 190 && fabs(history[3].canonical_yaw_deg - 10.0 * 360.0 / 4096.0) < 0.000001);
        assert(!history[3].continuity_valid && bus_calls == 1 && probe_calls == 2);
    } else if (strcmp(scenario, "logs") == 0) {
        stop_after = 41; run_task();
        assert(diagnostic_logs == 3 && health_logs == 1);
        assert(history[40].sample_counter == 41 && history[40].sample_time_us == 2000000);
    } else if (strcmp(scenario, "flapping") == 0) {
        stop_after = 41; run_task();
        assert(diagnostic_logs == 3 && health_logs == 5);
        assert(history[40].sample_counter == 21 && !history[40].continuity_valid);
    } else if (strcmp(scenario, "task_config") == 0) {
        run_task();
        assert(history[0].initialized && history[0].available && history[0].sample_valid);
        assert(history[0].raw == 3597 && history[0].magnitude == 2108 && history[0].agc == 64);
        assert(history[0].status == 0x67 && history[0].md && !history[0].ml && !history[0].mh);
        assert(bus_calls == 1 && device_calls == 1 && probe_calls == 1 && read_calls == 2);
    } else assert(0);
    puts("OK");
    return 0;
}
