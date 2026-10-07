// Production protocol/controller/transport with deterministic task, clock and executor shims.
#include <assert.h>
#include <setjmp.h>
#include <stdio.h>
#include <string.h>
#include "driver/uart.h"
#include "freertos/semphr.h"
#include "serial_transport.h"
#include "../../components/motion_controller/motion_controller.c"

struct stepper_executor { int unused; };
static struct stepper_executor executor;
static stepper_executor_state_t state = STEPPER_EXECUTOR_READY;
static TaskFunction_t worker_entry;
static jmp_buf idle;
static uint32_t notifications;
static int lock_depth, tx_locked, starts, stops, results, waits;
static bool enabled, injected, fail_ack, short_ack, fail_stop_ack, fail_result;
static bool timeout_window, timeout_stop_injected;
static int isolation_attempts;
static int enables, settle_waits, reference_commits;
static int64_t enabled_at, referenced_at;
static bool reference_observed;
static int64_t clock_us;
static uint64_t first_generation;
static const char *scenario;
#define HOST_TIME_US clock_us
#include "feedback_fixture.h"

static bool is_case(const char *name) { return strcmp(scenario, name) == 0; }
vprintf_like_t esp_log_set_vprintf(vprintf_like_t sink) { (void)sink; return NULL; }

static void motion(int seq, const char *id, double target, double speed)
{
    char line[513];
    snprintf(line, sizeof(line), "{\"type\":\"motion\",\"seq\":%d,\"motion_id\":\"%s\",\"axes\":{\"yaw\":{\"target_deg\":%.3f,\"speed_dps\":%.3f}}}", seq, id, target, speed);
    const bool sent = protocol_handle_line(line);
    assert(sent || fail_ack || short_ack);
}

static void stop_request(void)
{
    const bool sent = protocol_handle_line("{\"type\":\"stop\",\"seq\":12}");
    assert(sent || fail_stop_ack);
}

void host_enter(portMUX_TYPE *lock)
{
    assert(!lock_depth && !*lock);
    if (is_case("reference_stop") && !injected && enabled &&
        s_transaction.reference == MOTION_REFERENCE_UNREFERENCED &&
        clock_us >= enabled_at + (int64_t)YAW_ENABLE_SETTLE_MS * 1000) {
        injected = true;
        stop_request(); // Cancellation wins before the reference commit can acquire s_lock.
    }
    if (timeout_window) {
        // The worker observed still-running at wait(0), but has not claimed timeout yet.
        timeout_window = false;
        timeout_stop_injected = true;
        assert(s_transaction.phase == MOTION_TRANSACTION_RUNNING && !stops && !results);
        stop_request();
        assert(s_transaction.stop_generation == first_generation && !s_transaction.stop_replies_pending);
    }
    lock_depth = *lock = 1;
}
void host_exit(portMUX_TYPE *lock)
{
    assert(lock_depth == 1 && *lock == 1);
    lock_depth = *lock = 0;
    if (!reference_observed && s_transaction.reference == MOTION_REFERENCE_REFERENCED &&
        s_transaction.arming_started) {
        assert(enabled && clock_us >= enabled_at + (int64_t)YAW_ENABLE_SETTLE_MS * 1000);
        reference_observed = true;
        ++reference_commits;
        referenced_at = clock_us;
    }
    if (is_case("referenced_stop") && !injected && s_transaction.feedback_reference_ready) {
        injected = true;
        stop_request();
    }
    if (is_case("authorized_stop") && !injected && s_transaction.output_started &&
        s_transaction.phase == MOTION_TRANSACTION_RUNNING) {
        injected = true;
        stop_request(); // Start authorization already won; conservatively invalidate position.
    }
    if ((is_case("timeout_before_stop") || is_case("settle_timeout_before_stop")) && !timeout_stop_injected &&
        s_transaction.phase == MOTION_TRANSACTION_CLEANUP) {
        // Inject after the ownership commit, before executor fault cleanup starts.
        timeout_stop_injected = true;
        assert(s_transaction.timeout_committed && !s_transaction.stop_generation && !stops && !results);
        stop_request();
        assert(s_transaction.phase == MOTION_TRANSACTION_CLEANUP && !s_transaction.stop_generation);
    }
}
void host_log(const char *tag, const char *fmt, ...) { (void)tag; (void)fmt; assert(!lock_depth); }
int64_t esp_timer_get_time(void)
{
    if (is_case("settle_stop_timeout") && clock_us >= s_deadline_us && s_deadline_us != 0 &&
        s_transaction.phase == MOTION_TRANSACTION_RUNNING && !s_transaction.output_started &&
        !timeout_stop_injected) timeout_window = true;
    return clock_us;
}
void vTaskDelay(TickType_t ticks)
{
    assert(!lock_depth);
    clock_us += (int64_t)ticks * 1000;
    if (s_transaction.arming_started && s_transaction.reference == MOTION_REFERENCE_UNREFERENCED) {
        ++settle_waits;
        if (is_case("settle_stop") && !injected && clock_us >= enabled_at + 30000) {
            injected = true;
            stop_request();
        }
        if (is_case("settle_timeout") || is_case("settle_stop_timeout") || is_case("settle_timeout_before_stop")) {
            clock_us = s_deadline_us + 1;
        }
    }
}

BaseType_t xTaskCreatePinnedToCore(TaskFunction_t entry, const char *name, uint32_t stack,
                                  void *arg, unsigned int priority, TaskHandle_t *out, int core)
{
    (void)name; (void)stack; (void)arg; (void)priority; (void)core;
    worker_entry = entry; *out = &executor; return pdPASS;
}
BaseType_t xTaskNotifyGive(TaskHandle_t task) { assert(task && !lock_depth); ++notifications; return pdPASS; }
uint32_t ulTaskNotifyTake(BaseType_t clear, TickType_t ticks)
{
    assert(clear == pdTRUE && ticks == portMAX_DELAY && !lock_depth);
    if (!notifications) { assert(s_transaction.active_generation == 0); longjmp(idle, 1); }
    const uint32_t count = notifications; notifications = 0; return count;
}

SemaphoreHandle_t xSemaphoreCreateMutex(void) { return &tx_locked; }
BaseType_t xSemaphoreTake(SemaphoreHandle_t mutex, TickType_t ticks)
{
    assert(ticks == portMAX_DELAY && !*(int *)mutex); *(int *)mutex = 1; return pdTRUE;
}
BaseType_t xSemaphoreGive(SemaphoreHandle_t mutex) { assert(*(int *)mutex); *(int *)mutex = 0; return pdTRUE; }
int uart_driver_install(int p, int a, int b, int c, void *d, int e)
{ (void)p; (void)a; (void)b; (void)c; (void)d; (void)e; return ESP_OK; }
int uart_param_config(int p, const uart_config_t *c) { (void)p; (void)c; return ESP_OK; }
int uart_read_bytes(int p, void *b, unsigned int n, TickType_t t)
{ (void)p; (void)b; (void)n; (void)t; return 0; }
int uart_write_bytes(int port, const void *bytes, size_t length)
{
    (void)port;
    assert(tx_locked && length >= 2 && length <= 513);
    assert(((const char *)bytes)[length - 1] == '\n');
    char text[514]; memcpy(text, bytes, length); text[length] = '\0';
    if (fail_ack) return -1;
    if (short_ack) return (int)length - 1;
    if (fail_stop_ack && strstr(text, "\"request_type\":\"stop\"")) return -1;
    if (fail_result && strstr(text, "\"type\":\"motion_result\"")) return -1;
    assert(fwrite(bytes, 1, length, stdout) == length);
    return (int)length;
}

static bool output(const char *line, void *context)
{
    (void)context;
    assert(!lock_depth);
    if (strstr(line, "\"request_type\":\"motion\"")) {
        assert(!s_transaction.acknowledged && s_transaction.phase == MOTION_TRANSACTION_PENDING);
        assert(state != STEPPER_EXECUTOR_RUNNING); // No STEP before this ACK is written.
    }
    if (strstr(line, "\"request_type\":\"stop\"")) {
        if (s_transaction.stop_generation) {
            assert(s_transaction.stop_replies_pending && s_transaction.phase != MOTION_TRANSACTION_CLEANUP);
            assert(stops == 0); // Stop ACK precedes stop/cleanup.
        }
    }
    if (strstr(line, "\"type\":\"motion_result\"")) {
        assert(s_transaction.active_generation == 0 && s_transaction.phase == MOTION_TRANSACTION_IDLE);
        assert(state != STEPPER_EXECUTOR_RUNNING && state != STEPPER_EXECUTOR_STOPPING);
        ++results;
        if ((is_case("ready") || is_case("repeat_zero")) && results == 1) {
            // New acceptance BEFORE A's event write: checks snapshot and no post-release mutation.
            motion(11, "B", 0, 18);
            assert(s_transaction.active_generation > first_generation);
        }
        if ((is_case("completion_wins") || is_case("deadline_complete_stop")) && results == 1) stop_request();
        if (is_case("stop_before_timeout") || is_case("stop_before_timeout_ack_fail") || is_case("settle_stop_timeout")) {
            assert(timeout_stop_injected && enabled && !s_transaction.fault && !isolation_attempts);
            assert(state == STEPPER_EXECUTOR_STOPPED && !s_transaction.position_valid);
            assert(strstr(line, "\"outcome\":\"stopped\"") && !strstr(line, "failure_code"));
        }
        if (is_case("late") && results == 1) {
            assert(!yaw_stop(first_generation, true));
            assert(!yaw_fault(first_generation, ESP_ERR_INVALID_STATE, PROTOCOL_FAILURE_DEVICE_FAULT));
            yaw_cleanup_fault(first_generation, ESP_ERR_INVALID_STATE, PROTOCOL_FAILURE_DEVICE_FAULT);
            assert(!yaw_finish(first_generation, MOTION_TRANSACTION_COMPLETE, PROTOCOL_FAILURE_NONE));
            xTaskNotifyGive(s_task); // Stale wake must not produce a second terminal.
        }
    }
    return serial_transport_write_line(line);
}

esp_err_t stepper_executor_init(const stepper_executor_config_t *config, stepper_executor_t **out)
{ assert(config->max_pulses == 6400); *out = &executor; return ESP_OK; }
stepper_executor_state_t stepper_executor_state(const stepper_executor_t *axis)
{ assert(axis == &executor); return state; }
esp_err_t stepper_executor_enable(stepper_executor_t *axis, bool enable)
{
    assert(axis == &executor && !lock_depth);
    if (enable) {
        assert(s_transaction.acknowledged);
        ++enables;
        if (is_case("enable_fail")) return ESP_ERR_INVALID_STATE;
        if (!enabled) enabled_at = clock_us;
    }
    enabled = enable;
    return ESP_OK;
}
esp_err_t stepper_executor_start(stepper_executor_t *axis, int dir, const uint32_t *periods, size_t pulses)
{
    assert(axis == &executor && enabled && !lock_depth && s_transaction.acknowledged);
    assert(s_transaction.reference == MOTION_REFERENCE_REFERENCED && reference_commits == 1);
    assert(s_transaction.output_started && clock_us >= referenced_at);
    assert(pulses == 400 && dir == (s_delta_steps > 0 ? 0 : 1));
    for (size_t i = 0; i < pulses; ++i) assert(periods[i] == 6250);
    assert(stepper_executor_validate_profile(periods, pulses) == ESP_OK);
    ++starts;
    if (is_case("start_fail")) { state = STEPPER_EXECUTOR_FAULT; return ESP_ERR_INVALID_STATE; }
    state = STEPPER_EXECUTOR_RUNNING;
    return ESP_OK;
}
esp_err_t stepper_executor_wait(stepper_executor_t *axis, TickType_t ticks)
{
    assert(axis == &executor && !lock_depth);
    ++waits;
    if (ticks == 0) {
        if (state == STEPPER_EXECUTOR_DONE) { state = STEPPER_EXECUTOR_READY; return ESP_OK; }
        if (state == STEPPER_EXECUTOR_FAULT) return ESP_ERR_INVALID_STATE;
        if (is_case("stop_before_timeout") || is_case("stop_before_timeout_ack_fail")) timeout_window = true;
        return ESP_ERR_TIMEOUT;
    }
    if (!injected) {
        injected = true;
        if (is_case("busy")) motion(11, "B", 0, 18);
        if (is_case("stop") || is_case("stop_wins") || is_case("cleanup_fail") ||
            is_case("isolation_retry") || is_case("stop_ack_fail")) {
            stop_request();
            if (!is_case("stop_wins")) return ESP_ERR_TIMEOUT;
        }
    }
    if (is_case("runtime_fail")) { state = STEPPER_EXECUTOR_FAULT; return ESP_ERR_INVALID_STATE; }
    if (is_case("late_complete") || is_case("late_fault") || is_case("deadline_complete_stop")) {
        state = is_case("late_fault") ? STEPPER_EXECUTOR_FAULT : STEPPER_EXECUTOR_DONE;
        clock_us = s_deadline_us + 1; // Hardware terminal pending when the worker next gets CPU.
        return ESP_ERR_TIMEOUT;
    }
    if (is_case("timeout") || is_case("timeout_cleanup_fail") || is_case("stop_before_timeout") ||
        is_case("stop_before_timeout_ack_fail") || is_case("timeout_before_stop")) {
        clock_us += 1000000;
        return ESP_ERR_TIMEOUT;
    }
    state = STEPPER_EXECUTOR_READY;
    return ESP_OK;
}
esp_err_t stepper_executor_stop(stepper_executor_t *axis)
{
    assert(axis == &executor && !lock_depth && s_transaction.phase == MOTION_TRANSACTION_CLEANUP);
    ++stops;
    if (is_case("cleanup_fail") || is_case("timeout_cleanup_fail") || is_case("isolation_retry")) {
        state = STEPPER_EXECUTOR_FAULT;
        return ESP_ERR_INVALID_STATE;
    }
    state = STEPPER_EXECUTOR_STOPPED;
    return ESP_OK;
}

esp_err_t stepper_executor_fault_cleanup(stepper_executor_t *axis)
{
    assert(axis == &executor && !lock_depth && s_transaction.phase == MOTION_TRANSACTION_CLEANUP);
    assert(s_transaction.fault && !s_transaction.position_valid && !results);
    ++isolation_attempts;
    if (is_case("isolation_retry") && isolation_attempts == 1) {
        assert(enabled && s_transaction.active_generation != 0);
        return ESP_ERR_INVALID_STATE; // No isolation: must NOT release or publish a terminal yet.
    }
    enabled = false; // Independent EN HIGH barrier, even when stop/RMT cleanup fails.
    stepper_executor_stop(axis);
    state = STEPPER_EXECUTOR_FAULT;
    return ESP_OK;
}

int main(int argc, char **argv)
{
    assert(argc == 2); scenario = argv[1];
    serial_transport_init(); protocol_init("0.1.0"); protocol_set_output_handler(output, NULL);
    const stepper_executor_config_t config = { .max_pulses = 6400 };
    assert(motion_controller_init(&config) == ESP_OK && !enabled);
    protocol_set_motion_handler(motion_controller_request_yaw, motion_controller_motion_replied, NULL);
    protocol_set_stop_handler(motion_controller_request_stop, motion_controller_stop_replied, NULL);
    if (is_case("pong")) {
        assert(protocol_handle_line("{\"type\":\"ping\",\"seq\":2147483647}")); return 0;
    }
    assert(s_transaction.reference == MOTION_REFERENCE_UNREFERENCED && !s_transaction.position_valid);
    if (is_case("idle")) { stop_request(); assert(results == 0 && !s_transaction.position_valid); return 0; }
    if (is_case("max_result")) {
        const protocol_motion_result_t max_result = { .seq = 2147483647,
            .motion_id = "ABCDEFGHIJKLMNOPQRSTUVWXYZ012345", .outcome = PROTOCOL_MOTION_FAILED,
            .failure = PROTOCOL_FAILURE_EXECUTION_TIMEOUT, .position_valid = false };
        assert(protocol_send_motion_result(&max_result));
        protocol_motion_result_t invalid = max_result;
        invalid.failure = PROTOCOL_FAILURE_NONE;
        assert(!protocol_send_motion_result(&invalid));
        invalid = max_result; invalid.outcome = PROTOCOL_MOTION_COMPLETED;
        assert(!protocol_send_motion_result(&invalid));
        return 0;
    }
    if (is_case("validation")) {
        const char *bad[] = {
            "{\"type\":\"motion\",\"seq\":1.5}", "{\"type\":\"motion\",\"seq\":2147483648}",
            "{\"type\":\"motion\",\"seq\":-1}", "{\"type\":\"motion\",\"seq\":0}",
            "{\"type\":\"motion\",\"seq\":1,\"motion_id\":\"bad!\"}",
            "{\"type\":\"motion\",\"seq\":1,\"motion_id\":\"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456\"}",
            "{\"type\":\"motion\",\"seq\":1,\"motion_id\":\"A\",\"axes\":{\"yaw\":{\"target_deg\":0,\"speed_dps\":18},\"pitch\":{}}}",
            "{\"type\":\"motion\",\"seq\":1,\"motion_id\":\"A\",\"axes\":{\"yaw\":{\"target_deg\":361,\"speed_dps\":18}}}",
            "{\"type\":\"motion\",\"seq\":1,\"motion_id\":\"A\",\"axes\":{\"yaw\":{\"target_deg\":0,\"speed_dps\":18,\"duration_ms\":1.5}}}",
            "{\"type\":\"motion\",\"seq\":01}",
        };
        for (size_t i = 0; i < sizeof(bad) / sizeof(bad[0]); ++i) assert(protocol_handle_line(bad[i]));
        assert(!starts && !results && !s_transaction.active_generation); return 0;
    }
    if (is_case("unknown")) s_transaction.reference = MOTION_REFERENCE_UNKNOWN_LOCKED;
    if (is_case("pre_fault")) state = STEPPER_EXECUTOR_FAULT;
    fail_ack = is_case("ack_fail");
    short_ack = is_case("short_ack");
    fail_stop_ack = is_case("stop_ack_fail") || is_case("stop_before_timeout_ack_fail");
    fail_result = is_case("result_fail");
    if (is_case("duration")) {
        assert(protocol_handle_line("{\"type\":\"motion\",\"seq\":10,\"motion_id\":\"A\",\"axes\":{\"yaw\":{\"target_deg\":45,\"speed_dps\":18,\"duration_ms\":1}}}"));
        assert(s_watchdog_budget_us > 4850000); // Feedback/correction included; duration does not override it.
    } else {
        motion(10, "A", (is_case("zero") || is_case("first_zero") || is_case("repeat_zero")) ? 0 : 45,
               is_case("low") ? 1 : 18);
    }
    first_generation = s_transaction.active_generation;
    if (is_case("unknown") || is_case("low") || is_case("pre_fault") || is_case("ack_fail") || is_case("short_ack")) {
        assert(!first_generation && !notifications && !starts && !results && !enables && !enabled);
        if (is_case("ack_fail") || is_case("short_ack")) {
            assert(s_transaction.reference == MOTION_REFERENCE_UNREFERENCED && !s_transaction.position_valid);
        }
        return 0;
    }
    assert(first_generation && s_transaction.acknowledged && starts == 0);
    assert(s_watchdog_budget_us > ((is_case("zero") || is_case("first_zero") || is_case("repeat_zero")) ? 1100000 : 4850000));
    if (is_case("pending_stop")) stop_request();
    if (setjmp(idle) == 0) worker_entry(NULL);
    assert(!s_transaction.active_generation && !lock_depth && !tx_locked);
    assert(results == ((is_case("ready") || is_case("repeat_zero")) ? 2 : 1));
    if (is_case("settle_stop") || is_case("reference_stop") || is_case("settle_stop_timeout")) {
        assert(!starts && !reference_commits && enabled && !s_transaction.fault);
        assert(s_transaction.reference == MOTION_REFERENCE_UNKNOWN_LOCKED && !s_transaction.position_valid);
        motion(13, "unknown_zero", 0, 18);
        motion(14, "unknown_45", 45, 18);
        assert(!starts && enables == 1 && results == 1 && reference_commits == 0);
        return 0;
    }
    if (is_case("settle_timeout") || is_case("settle_timeout_before_stop") || is_case("enable_fail")) {
        assert(!starts && !reference_commits && !enabled && s_transaction.fault);
        assert(s_transaction.reference == MOTION_REFERENCE_FAULT && !s_transaction.position_valid);
        return 0;
    }
    if (is_case("referenced_stop")) {
        assert(!starts && reference_commits == 1 && enabled && s_transaction.position_valid);
        assert(s_transaction.reference == MOTION_REFERENCE_REFERENCED && s_transaction.current_steps == 0);
        return 0;
    }
    if (is_case("authorized_stop")) {
        assert(starts == 1 && stops == 1 && enabled && !s_transaction.position_valid);
        assert(s_transaction.reference == MOTION_REFERENCE_UNKNOWN_LOCKED && reference_commits == 1);
        return 0;
    }
    if (is_case("stop") || is_case("stop_wins") || is_case("stop_ack_fail") ||
        is_case("stop_before_timeout") || is_case("stop_before_timeout_ack_fail")) {
        assert(stops == 1 && enabled && !s_transaction.position_valid);
        assert(!s_transaction.fault && !isolation_attempts);
        motion(13, "unknown_after_stop", 0, 18);
    } else if (is_case("pending_stop")) {
        assert(!starts && stops == 1 && !enabled && !s_transaction.position_valid && s_transaction.current_steps == 0);
        assert(s_transaction.reference == MOTION_REFERENCE_UNKNOWN_LOCKED);
    } else if (is_case("runtime_fail") || is_case("start_fail") || is_case("timeout") ||
               is_case("cleanup_fail") || is_case("timeout_cleanup_fail") || is_case("late_fault") ||
               is_case("isolation_retry") || is_case("timeout_before_stop") ||
               is_case("late_complete") || is_case("deadline_complete_stop")) {
        assert(stops >= 1 && !enabled && !s_transaction.position_valid && s_transaction.fault);
        motion(13, "fault_after_failure", 0, 18);
        assert(starts == 1); // Rejection cannot start a new waveform after fault containment.
        if (is_case("isolation_retry")) assert(isolation_attempts == 2);
    } else {
        assert(stops == 0 && s_transaction.position_valid);
        const bool zero = is_case("ready") || is_case("zero") || is_case("first_zero") || is_case("repeat_zero");
        assert(s_transaction.current_steps == (zero ? 0 : 400));
        assert(s_transaction.reference == MOTION_REFERENCE_REFERENCED && reference_commits == 1);
        if (is_case("first_zero") || is_case("repeat_zero")) {
            assert(starts == 0 && enables == 1 && settle_waits == YAW_ENABLE_SETTLE_MS);
            assert(referenced_at == (int64_t)YAW_ENABLE_SETTLE_MS * 1000);
        }
        if (is_case("first_45")) {
            assert(starts == 1 && enables == 1 && settle_waits == YAW_ENABLE_SETTLE_MS);
            assert(referenced_at == (int64_t)YAW_ENABLE_SETTLE_MS * 1000);
        }
    }
    if (is_case("result_fail")) {
        fail_result = false;
        motion(11, "B", 0, 18);
        if (setjmp(idle) == 0) worker_entry(NULL);
        assert(results == 2 && starts == 2 && !s_transaction.active_generation && s_transaction.current_steps == 0);
    }
    return 0;
}
