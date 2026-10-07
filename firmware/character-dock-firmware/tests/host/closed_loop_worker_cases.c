#include <assert.h>
#include <setjmp.h>
#include <stdio.h>
#include <string.h>
#include "../../components/motion_controller/motion_controller.c"

struct stepper_executor { int unused; };
static struct stepper_executor axis;
static stepper_executor_state_t state = STEPPER_EXECUTOR_READY;
static const char *scenario;
static TaskFunction_t entry;
static jmp_buf idle;
static unsigned notifications, starts, results, stops, enables;
static int depth;
static int64_t now, count = 1000;
static int32_t pending_steps;
static size_t pulses[8];
static int dirs[8];
static bool enabled, injected, bad_preflight;
static protocol_motion_result_t terminal;
static uint64_t generation;
static int64_t original_deadline;
static bool race_next_lock;
static unsigned settle_clock_reads, verify_logs;

static bool race(void) { return strncmp(scenario, "race_", 5) == 0; }

static bool is(const char *s) { return strcmp(scenario, s) == 0; }
static void stop_request(void)
{
    uint64_t ticket;
    assert(motion_controller_request_stop(&ticket, NULL) == PROTOCOL_ACCEPTED);
    motion_controller_stop_replied(ticket, true, NULL);
}
static void submit(double target, bool ack)
{
    protocol_yaw_motion_t r = { .seq = (int)results + 1, .target_deg = target, .speed_dps = 18 };
    strcpy(r.motion_id, "closed_loop");
    uint64_t ticket;
    assert(motion_controller_request_yaw(&r, &ticket, NULL) == PROTOCOL_ACCEPTED);
    generation = ticket;
    motion_controller_motion_replied(ticket, ack, NULL);
    original_deadline = s_deadline_us;
}
static void run(void) { if (setjmp(idle) == 0) entry(NULL); }
int64_t esp_timer_get_time(void)
{
    if (!depth && !injected && is("race_reference") && now >= 100000 &&
        s_transaction.arming_started && s_transaction.reference == MOTION_REFERENCE_UNREFERENCED &&
        ++settle_clock_reads == 2) race_next_lock = true;
    return now;
}
void host_enter(portMUX_TYPE *l)
{
    assert(!depth && !*l);
    if (race_next_lock) {
        assert(!injected && now < s_deadline_us);
        now = s_deadline_us + (is("race_completion_before") ? -1 : is("race_completion_equal") ? 0 : 1);
        race_next_lock = false;
        injected = true;
    }
    depth = *l = 1;
}
void host_exit(portMUX_TYPE *l)
{
    assert(depth == 1); depth = *l = 0;
    if (!injected && (is("race_completion") || is("race_completion_equal") || is("race_completion_before")) &&
        s_transaction.endpoint_verified) race_next_lock = true;
    if (!injected && is("stop_ready") && s_transaction.feedback_reference_ready) {
        injected = true; stop_request();
    }
    if (!injected && is("stop_correction") && s_transaction.burst_sequence == 2 && s_transaction.burst_active) {
        injected = true; stop_request();
    }
    if (!injected && is("timeout_wins_verify_stop") && s_transaction.timeout_committed) {
        injected = true; stop_request();
    }
}
void host_log(const char *tag, const char *fmt, ...)
{
    (void)tag; assert(!depth);
    if (strncmp(fmt, "yaw verify:", 11) == 0) ++verify_logs;
}
void vTaskDelay(TickType_t ticks)
{
    assert(!depth); now += (int64_t)ticks * 1000;
    if (!injected && is("stop_reference") && s_transaction.reference == MOTION_REFERENCE_REFERENCED &&
        !s_transaction.feedback_reference_ready) { injected = true; stop_request(); }
    if ((is("timeout_verify") || is("stop_wins_verify_timeout") || is("timeout_wins_verify_stop")) &&
        starts && state == STEPPER_EXECUTOR_READY) {
        now = s_deadline_us + 1;
        if (!injected && is("stop_wins_verify_timeout")) { injected = true; stop_request(); }
    }
}
BaseType_t xTaskCreatePinnedToCore(TaskFunction_t fn, const char *name, uint32_t stack, void *arg,
    unsigned int priority, TaskHandle_t *out, int core)
{ (void)name; (void)stack; (void)arg; (void)priority; (void)core; entry = fn; *out = &axis; return pdPASS; }
BaseType_t xTaskNotifyGive(TaskHandle_t task) { assert(task && !depth); ++notifications; return pdPASS; }
uint32_t ulTaskNotifyTake(BaseType_t clear, TickType_t ticks)
{
    assert(clear == pdTRUE && ticks == portMAX_DELAY && !depth);
    if (!notifications) { assert(!s_transaction.active_generation); longjmp(idle, 1); }
    const unsigned n = notifications; notifications = 0; return n;
}
bool yaw_observer_get_snapshot(yaw_observer_snapshot_t *out)
{
    assert(!depth);
    const int64_t time = (now / 50000) * 50000;
    *out = (yaw_observer_snapshot_t) { .initialized = true, .available = true,
        .sample_valid = true, .continuity_valid = true, .health = YAW_OBSERVER_READY,
        .md = true, .sample_counter = (uint64_t)(time / 50000) + 1, .sample_time_us = time,
        .canonical_yaw_counts = count, .agc = 65, .magnitude = 2100 };
    if (bad_preflight) out->sample_time_us = now - 150001;
    if (is("reference_failed") || (starts && is("unavailable"))) out->available = false;
    if (starts && is("continuity")) out->continuity_valid = false;
    if (starts && is("magnet")) out->mh = true;
    if (starts && is("stable_timeout")) out->canonical_yaw_counts += (out->sample_counter % 2) ? 10 : -10;
    if (!injected && ((is("stop_verify") && starts == 1) || (is("stop_reverify") && starts == 2)) &&
        state == STEPPER_EXECUTOR_READY) { injected = true; stop_request(); }
    if (!injected && results == 1 && s_transaction.active_generation &&
        (is("stop_zero_verify") || is("stop_zero_drift"))) { injected = true; stop_request(); }
    if (is("first_zero_drift") && s_feedback.established) out->canonical_yaw_counts += 10;
    // Preflight returns a healthy sample before the lock is acquired. Move time
    // only on the following lock entry, at the real production burst grant.
    if (!injected && s_feedback.established && state == STEPPER_EXECUTOR_READY &&
        ((is("race_primary") && !starts) ||
         (is("race_correction1") && starts == 1 && verify_logs == 1) ||
         (is("race_correction2") && starts == 2 && verify_logs == 2))) race_next_lock = true;
    return true;
}
bool protocol_send_motion_result(const protocol_motion_result_t *r)
{
    assert(!depth && !s_transaction.active_generation && state != STEPPER_EXECUTOR_RUNNING);
    terminal = *r; ++results;
    if (r->outcome == PROTOCOL_MOTION_COMPLETED) {
        assert(r->position_valid && s_transaction.endpoint_verified);
        assert(s_transaction.current_steps == s_transaction.target_steps);
    }
    if (is("next_motion") && results == 1) submit(0, true);
    return true;
}
esp_err_t stepper_executor_init(const stepper_executor_config_t *config, stepper_executor_t **out)
{ assert(!depth && config->max_pulses == 6400); *out = &axis; return ESP_OK; }
stepper_executor_state_t stepper_executor_state(const stepper_executor_t *a) { assert(a == &axis); return state; }
esp_err_t stepper_executor_enable(stepper_executor_t *a, bool enable)
{ assert(a == &axis && !depth && s_transaction.acknowledged); enabled = enable; ++enables; return ESP_OK; }
esp_err_t stepper_executor_start_burst(stepper_executor_t *a, int dir, const uint32_t *periods,
    size_t n, uint32_t *ticket)
{
    assert(a == &axis && !depth && enabled && s_transaction.feedback_reference_ready);
    assert(state == STEPPER_EXECUTOR_READY || state == STEPPER_EXECUTOR_STOPPED);
    assert(s_transaction.current_steps == (is("next_motion") && results ? 400 : 0));
    assert(s_deadline_us == original_deadline);
    assert(n && stepper_executor_validate_profile(periods, n) == ESP_OK);
    assert(starts < 8); pulses[starts] = n; dirs[starts] = dir;
    ++starts; *ticket = starts; pending_steps = dir ? -(int32_t)n : (int32_t)n;
    state = STEPPER_EXECUTOR_RUNNING;
    return ESP_OK;
}
esp_err_t stepper_executor_wait_burst(stepper_executor_t *a, uint32_t ticket, TickType_t ticks)
{
    assert(a == &axis && !depth && ticket == starts && s_deadline_us == original_deadline);
    if (!injected && is("stop_primary")) { injected = true; stop_request(); return ESP_ERR_TIMEOUT; }
    if (is("hard_fault")) { state = STEPPER_EXECUTOR_FAULT; return ESP_ERR_INVALID_STATE; }
    if (is("timeout_correction") && starts == 2) { now = s_deadline_us + 1; return ESP_ERR_TIMEOUT; }
    (void)ticks;
    if (is("old_burst") && starts == 2) {
        const int64_t ledger = s_transaction.actuator_step_ledger;
        assert(!motion_transaction_reap_burst(&s_transaction, generation, 1));
        assert(!motion_transaction_reap_burst(&s_transaction, generation - 1, 2));
        assert(!motion_transaction_verify_endpoint(&s_transaction, generation - 1));
        assert(s_transaction.actuator_step_ledger == ledger && s_transaction.burst_active);
    }
    if (starts == 1 && !results && (is("correction") || is("no_improvement") || is("old_burst") ||
        is("stop_correction") || is("stop_reverify") || is("timeout_correction"))) count += 503;
    else if (is("no_improvement")) { /* Simulated stalled response, not production policy. */ }
    else if (is("budget") || is("race_correction1") || is("race_correction2")) count += starts == 1 ? 300 : 3;
    else if (is("band")) count += starts == 1 ? 506 : 0;
    else count += (int64_t)round(pending_steps * (4096.0 / 3200.0));
    state = STEPPER_EXECUTOR_READY;
    return ESP_OK;
}
esp_err_t stepper_executor_stop(stepper_executor_t *a)
{ assert(a == &axis && !depth && s_transaction.phase == MOTION_TRANSACTION_CLEANUP); ++stops; state = STEPPER_EXECUTOR_STOPPED; return ESP_OK; }
esp_err_t stepper_executor_fault_cleanup(stepper_executor_t *a)
{ assert(a == &axis && !depth); enabled = false; ++stops; state = STEPPER_EXECUTOR_FAULT; return ESP_OK; }

static uint32_t advance(yaw_advance_t action, int32_t steps)
{
    portENTER_CRITICAL(&s_lock);
    const uint32_t result = yaw_advance_locked(generation, action, steps);
    portEXIT_CRITICAL(&s_lock);
    return result;
}

static void assert_late_worker(void)
{
    const motion_transaction_state_t saved = s_transaction;
    const unsigned saved_results = results, saved_starts = starts, saved_enables = enables;
    const yaw_advance_t actions[] = { YAW_ADVANCE_ARM, YAW_ADVANCE_REFERENCE,
        YAW_ADVANCE_FEEDBACK_REFERENCE, YAW_ADVANCE_PHASE, YAW_ADVANCE_BURST,
        YAW_ADVANCE_VERIFY, YAW_ADVANCE_COMPLETE, YAW_ADVANCE_FEEDBACK_FAILURE };
    for (size_t i = 0; i < sizeof(actions) / sizeof(actions[0]); ++i) assert(!advance(actions[i], 7));
    assert(!yaw_finish(generation, MOTION_TRANSACTION_COMPLETE, PROTOCOL_FAILURE_NONE));
    assert(!yaw_feedback_fail(generation, YAW_FEEDBACK_NOT_CONVERGED));
    assert(!memcmp(&saved, &s_transaction, sizeof(saved)));
    assert(results == saved_results && starts == saved_starts && enables == saved_enables);
}

static void boundary_case(void)
{
    const bool before = strncmp(scenario, "before_", 7) == 0;
    const char *action = scenario + (before ? 7 : 9); // boundary_ / before_
    const yaw_advance_t transition = strcmp(action, "arm") == 0 ? YAW_ADVANCE_ARM :
        strcmp(action, "reference") == 0 ? YAW_ADVANCE_REFERENCE :
        strcmp(action, "feedback") == 0 ? YAW_ADVANCE_FEEDBACK_REFERENCE :
        strcmp(action, "verify") == 0 ? YAW_ADVANCE_VERIFY :
        strcmp(action, "complete") == 0 ? YAW_ADVANCE_COMPLETE :
        strcmp(action, "phase") == 0 ? YAW_ADVANCE_PHASE :
        strcmp(action, "feedback_failure") == 0 ? YAW_ADVANCE_FEEDBACK_FAILURE : YAW_ADVANCE_BURST;
    submit(45, true);
    if (transition != YAW_ADVANCE_ARM) assert(advance(YAW_ADVANCE_ARM, 0));
    if (transition != YAW_ADVANCE_ARM && transition != YAW_ADVANCE_REFERENCE) {
        assert(advance(YAW_ADVANCE_REFERENCE, 0));
        if (transition != YAW_ADVANCE_FEEDBACK_REFERENCE) {
            assert(advance(YAW_ADVANCE_FEEDBACK_REFERENCE, 0));
            s_feedback = (yaw_feedback_reference_t) { .established = true, .zero_count = count };
        }
    }
    if (transition == YAW_ADVANCE_VERIFY || transition == YAW_ADVANCE_COMPLETE || strcmp(action, "correction") == 0) {
        const uint32_t burst = advance(YAW_ADVANCE_BURST, 400);
        assert(burst && motion_transaction_reap_burst(&s_transaction, generation, burst));
        if (transition == YAW_ADVANCE_COMPLETE) assert(advance(YAW_ADVANCE_VERIFY, 0));
    }
    // A preliminary outside-lock check succeeds; the actual decision reads
    // a different time inside the production helper's critical section.
    assert(esp_timer_get_time() < s_deadline_us);
    const motion_transaction_state_t previous = s_transaction;
    now = s_deadline_us - (before ? 1 : 0);
    const uint32_t granted = transition == YAW_ADVANCE_COMPLETE
        ? yaw_finish(generation, MOTION_TRANSACTION_COMPLETE, PROTOCOL_FAILURE_NONE)
        : advance(transition, 7);
    assert((granted != 0) == before);
    assert(!starts);
    if (!before) {
        assert(s_transaction.timeout_committed && s_transaction.phase == MOTION_TRANSACTION_CLEANUP);
        assert(s_transaction.current_steps == 0 && !results);
        assert(s_transaction.reference == previous.reference && s_transaction.arming_started == previous.arming_started);
        assert(s_transaction.feedback_reference_ready == previous.feedback_reference_ready);
        assert(s_transaction.endpoint_verified == previous.endpoint_verified && s_transaction.output_started == previous.output_started);
        assert(s_transaction.burst_sequence == previous.burst_sequence && s_transaction.burst_active == previous.burst_active);
        assert(s_transaction.actuator_step_ledger == previous.actuator_step_ledger);
        assert_late_worker();
        uint64_t stop_ticket = 99;
        assert(motion_controller_request_stop(&stop_ticket, NULL) == PROTOCOL_ACCEPTED && !stop_ticket);
        yaw_cleanup_fault(generation, ESP_ERR_TIMEOUT, PROTOCOL_FAILURE_EXECUTION_TIMEOUT);
        assert(results == 1 && terminal.outcome == PROTOCOL_MOTION_FAILED && !terminal.position_valid);
        assert(terminal.failure == PROTOCOL_FAILURE_EXECUTION_TIMEOUT && !enabled && s_transaction.fault);
        assert_late_worker();
    } else if (transition == YAW_ADVANCE_COMPLETE) {
        assert(results == 1 && terminal.outcome == PROTOCOL_MOTION_COMPLETED && terminal.position_valid);
        assert(s_transaction.current_steps == 400 && !s_transaction.timeout_committed);
    } else {
        assert(!s_transaction.timeout_committed && !results);
    }
}

int main(int argc, char **argv)
{
    assert(argc == 2); scenario = argv[1];
    const stepper_executor_config_t config = { .max_pulses = 6400 };
    assert(motion_controller_init(&config) == ESP_OK && !enabled);
    if (strncmp(scenario, "boundary_", 9) == 0 || strncmp(scenario, "before_", 7) == 0) {
        boundary_case(); puts("OK"); return 0;
    }
    const bool zero = is("first_zero") || is("zero_verify") || is("zero_drift") || is("preflight") ||
        is("stop_zero_verify") || is("stop_zero_drift") || is("first_zero_drift");
    submit(zero ? 0 : 45, !is("ack_fail")); run();
    if (is("ack_fail")) { assert(!enables && !starts && !results && !enabled); puts("OK"); return 0; }
    if (is("zero_verify") || is("zero_drift") || is("preflight") || is("stop_zero_verify") || is("stop_zero_drift")) {
        assert(results == 1 && !starts && s_feedback.established);
        if (is("zero_drift") || is("stop_zero_drift")) count -= 10;
        if (is("preflight")) bad_preflight = true;
        submit(is("preflight") ? 45 : 0, true); run();
        assert(results == 2);
    }
    assert(!depth && !s_transaction.active_generation);
    if (race() && !is("race_completion_before")) {
        assert(injected && results == 1 && terminal.outcome == PROTOCOL_MOTION_FAILED && !terminal.position_valid);
        assert(terminal.failure == PROTOCOL_FAILURE_EXECUTION_TIMEOUT && s_transaction.fault && !enabled);
        assert(s_transaction.current_steps == 0);
        if (is("race_primary") || is("race_reference")) assert(!starts && !s_transaction.output_started);
        if (is("race_reference")) assert(!s_transaction.feedback_reference_ready && !s_feedback.established);
        if (is("race_correction1")) assert(starts == 1 && s_transaction.burst_sequence == 1);
        if (is("race_correction2")) assert(starts == 2 && s_transaction.burst_sequence == 2);
        if (is("race_completion") || is("race_completion_equal")) assert(starts == 1);
        assert_late_worker();
    } else if (is("timeout_verify") || is("timeout_correction") || is("hard_fault") || is("timeout_wins_verify_stop")) {
        assert(terminal.outcome == PROTOCOL_MOTION_FAILED && !terminal.position_valid && s_transaction.fault && !enabled);
        assert(terminal.failure == (is("hard_fault") ? PROTOCOL_FAILURE_DEVICE_FAULT : PROTOCOL_FAILURE_EXECUTION_TIMEOUT));
    } else if (strncmp(scenario, "stop_", 5) == 0) {
        assert(terminal.outcome == PROTOCOL_MOTION_STOPPED && enabled && !s_transaction.fault);
        assert(terminal.position_valid == (is("stop_ready") || is("stop_zero_verify")));
    } else if (is("reference_failed") || is("unavailable") || is("continuity") || is("magnet") ||
               is("stable_timeout") || is("no_improvement") || is("budget") || is("preflight") || is("band") || is("first_zero_drift")) {
        assert(terminal.outcome == PROTOCOL_MOTION_FAILED && terminal.failure == PROTOCOL_FAILURE_DEVICE_FAULT);
        assert(!terminal.position_valid && !s_transaction.fault && s_transaction.reference == MOTION_REFERENCE_UNKNOWN_LOCKED);
        assert(s_transaction.current_steps == 0);
        if (is("preflight") || is("reference_failed") || is("first_zero_drift")) assert(!starts);
        if (is("no_improvement")) assert(starts == 2 && s_transaction.actuator_step_ledger == 407);
        if (is("budget")) assert(starts == 4 && s_transaction.actuator_step_ledger == 444);
    } else {
        if (is("race_completion_before")) assert(injected && results == 1 && starts == 1);
        assert(terminal.outcome == PROTOCOL_MOTION_COMPLETED && terminal.position_valid && !s_transaction.fault);
        if (is("first_zero") || is("zero_verify")) assert(!starts && enables == 1);
        if (is("correction") || is("old_burst")) assert(starts == 2 && pulses[1] == 7 && dirs[1] == 0 && s_transaction.actuator_step_ledger == 407);
        if (is("zero_drift")) assert(starts == 1 && pulses[0] == 8 && s_transaction.current_steps == 0 && s_transaction.actuator_step_ledger == 8);
        if (is("next_motion")) assert(results == 2 && starts == 2 && s_transaction.current_steps == 0 && s_transaction.actuator_step_ledger == 0);
    }
    puts("OK"); return 0;
}
