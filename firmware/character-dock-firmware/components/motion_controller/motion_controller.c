#include "motion_controller.h"
#include "motion_transaction.h"
#include "yaw_feedback.h"

#include <math.h>
#include <stdint.h>
#include <string.h>
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/task.h"

#define YAW_PULSES_PER_REV 3200
#define YAW_START_PPS 160.0
#define YAW_MAX_RAMP_PULSES 200
#define YAW_ENABLE_SETTLE_MS 100 // Prototype validation value; not product-calibrated/final.
// Exact waveform duration + 50% scheduling allowance + 1 s startup/notification allowance.
#define YAW_WATCHDOG_OVERHEAD_US 1000000

static const char *TAG = "motion_controller";
static stepper_executor_t *s_yaw;
static TaskHandle_t s_task;
static portMUX_TYPE s_lock = portMUX_INITIALIZER_UNLOCKED;
static uint32_t s_periods[MOTION_CONTROLLER_MAX_PULSES];
// State and request are protected by short critical sections, never across executor calls.
static motion_transaction_state_t s_transaction;
static protocol_yaw_motion_t s_request;
static int32_t s_delta_steps;
static int64_t s_watchdog_budget_us;
static int64_t s_deadline_us;
static yaw_feedback_reference_t s_feedback;
static yaw_feedback_reason_t s_feedback_failure;

static double yaw_pps(double speed_dps)
{
    return speed_dps * ((double)YAW_PULSES_PER_REV / 360.0);
}

typedef enum {
    YAW_ADVANCE_ARM, YAW_ADVANCE_REFERENCE, YAW_ADVANCE_FEEDBACK_REFERENCE,
    YAW_ADVANCE_VERIFY, YAW_ADVANCE_BURST, YAW_ADVANCE_COMPLETE,
    YAW_ADVANCE_PHASE, YAW_ADVANCE_FEEDBACK_FAILURE,
} yaw_advance_t;

// Caller holds s_lock. Clock, timeout ownership and the authorized transition
// share one linearization point; all hardware/cleanup/TX stays outside this lock.
static uint32_t yaw_advance_locked(uint64_t generation, yaw_advance_t advance, int32_t steps)
{
    if (!motion_transaction_matches(&s_transaction, generation) || !s_transaction.acknowledged ||
        (s_transaction.phase != MOTION_TRANSACTION_PENDING && s_transaction.phase != MOTION_TRANSACTION_RUNNING) ||
        motion_transaction_stop_requested(&s_transaction, generation)) return 0;
    if (esp_timer_get_time() >= s_deadline_us) {
        motion_transaction_claim_timeout(&s_transaction, generation);
        return 0;
    }
    switch (advance) {
    case YAW_ADVANCE_ARM: return motion_transaction_mark_arming(&s_transaction, generation);
    case YAW_ADVANCE_REFERENCE: return motion_transaction_commit_reference(&s_transaction, generation);
    case YAW_ADVANCE_FEEDBACK_REFERENCE: return motion_transaction_commit_feedback_reference(&s_transaction, generation);
    case YAW_ADVANCE_VERIFY: return motion_transaction_verify_endpoint(&s_transaction, generation);
    case YAW_ADVANCE_BURST: return motion_transaction_authorize_burst(&s_transaction, generation, steps);
    case YAW_ADVANCE_COMPLETE:
        return motion_transaction_claim_completion(&s_transaction, generation) &&
               motion_transaction_finish(&s_transaction, generation, MOTION_TRANSACTION_COMPLETE);
    case YAW_ADVANCE_FEEDBACK_FAILURE: return motion_transaction_claim_cleanup(&s_transaction, generation);
    case YAW_ADVANCE_PHASE: return 1;
    default: return 0;
    }
}

static bool yaw_claim_cleanup(uint64_t generation)
{
    portENTER_CRITICAL(&s_lock);
    const bool claimed = motion_transaction_claim_cleanup(&s_transaction, generation);
    portEXIT_CRITICAL(&s_lock);
    return claimed;
}

static motion_transaction_timeout_claim_t yaw_claim_timeout(uint64_t generation)
{
    portENTER_CRITICAL(&s_lock);
    yaw_advance_locked(generation, YAW_ADVANCE_PHASE, 0);
    const motion_transaction_timeout_claim_t claimed =
        motion_transaction_matches(&s_transaction, generation) && s_transaction.timeout_committed
            ? MOTION_TRANSACTION_TIMEOUT_CLAIMED :
        motion_transaction_stop_requested(&s_transaction, generation)
            ? MOTION_TRANSACTION_TIMEOUT_STOP_WON : MOTION_TRANSACTION_TIMEOUT_UNAVAILABLE;
    portEXIT_CRITICAL(&s_lock);
    return claimed;
}

static bool yaw_finish(uint64_t generation, motion_transaction_result_t result, protocol_failure_t failure)
{
    protocol_motion_result_t terminal = {0};
    portENTER_CRITICAL(&s_lock);
    const bool finished = result == MOTION_TRANSACTION_COMPLETE
        ? yaw_advance_locked(generation, YAW_ADVANCE_COMPLETE, 0) != 0
        : (!s_transaction.timeout_committed || failure == PROTOCOL_FAILURE_EXECUTION_TIMEOUT) &&
          motion_transaction_finish(&s_transaction, generation, result);
    const int32_t current_steps = s_transaction.current_steps;
    if (finished) {
        terminal.seq = s_request.seq;
        memcpy(terminal.motion_id, s_request.motion_id, sizeof(terminal.motion_id));
        terminal.outcome = result == MOTION_TRANSACTION_COMPLETE ? PROTOCOL_MOTION_COMPLETED :
                            (result == MOTION_TRANSACTION_FAULT || result == MOTION_TRANSACTION_FEEDBACK_FAILED)
                                ? PROTOCOL_MOTION_FAILED : PROTOCOL_MOTION_STOPPED;
        terminal.failure = failure;
        terminal.position_valid = s_transaction.position_valid;
    }
    portEXIT_CRITICAL(&s_lock);
    // Only this local snapshot survives release. No old hardware/state writes occur after it.
    if (finished && !protocol_send_motion_result(&terminal)) {
        ESP_LOGE(TAG, "motion_result TX failed; terminal is not replayed");
    }
    if (finished && result == MOTION_TRANSACTION_COMPLETE) {
        ESP_LOGI(TAG, "yaw transaction complete; generation=%llu verified nominal target=%ld steps",
                 (unsigned long long)generation, (long)current_steps);
    }
    return finished;
}

static void yaw_cleanup_fault(uint64_t generation, esp_err_t err, protocol_failure_t failure)
{
    portENTER_CRITICAL(&s_lock);
    const bool owned = motion_transaction_matches(&s_transaction, generation) &&
                       s_transaction.phase == MOTION_TRANSACTION_CLEANUP;
    if (owned) {
        s_transaction.position_valid = false;
        s_transaction.fault = true;
        s_transaction.reference = MOTION_REFERENCE_FAULT;
    }
    portEXIT_CRITICAL(&s_lock);
    if (!owned) return;
    // Never publish a terminal while power-output isolation is unconfirmed.
    bool warned = false;
    while (stepper_executor_fault_cleanup(s_yaw) != ESP_OK) {
        if (!warned) ESP_LOGE(TAG, "EN isolation failed; fault latched, transaction quarantined");
        warned = true;
        vTaskDelay(pdMS_TO_TICKS(100) + 1);
    }
    yaw_finish(generation, MOTION_TRANSACTION_FAULT, failure);
    ESP_LOGE(TAG, "executor fault=%s; EN HIGH isolation established; position UNKNOWN; device fault latched",
             esp_err_to_name(err));
}

static bool yaw_fault(uint64_t generation, esp_err_t err, protocol_failure_t failure)
{
    if (!yaw_claim_cleanup(generation)) return false;
    yaw_cleanup_fault(generation, err, failure);
    return true;
}

static bool yaw_stop(uint64_t generation, bool running)
{
    yaw_observer_snapshot_t sample;
    const bool feedback_healthy = s_feedback.established && yaw_observer_get_snapshot(&sample) &&
        yaw_feedback_health(&sample, esp_timer_get_time()) == YAW_FEEDBACK_OK;
    // This claim also guards hardware side effects; stale cleanup never touches a new RMT job.
    if (!yaw_claim_cleanup(generation)) return false;
    const double last_nominal_yaw = (double)s_transaction.current_steps * 360.0 / YAW_PULSES_PER_REV;
    const bool last_position_healthy = feedback_healthy &&
        fabs(yaw_feedback_degrees(&s_feedback, sample.canonical_yaw_counts) - last_nominal_yaw) <= YAW_FEEDBACK_SUCCESS_DEG;
    if (!running && !last_position_healthy) {
        portENTER_CRITICAL(&s_lock);
        s_transaction.reference = MOTION_REFERENCE_UNKNOWN_LOCKED;
        s_transaction.position_valid = false;
        portEXIT_CRITICAL(&s_lock);
    }
    const esp_err_t err = stepper_executor_stop(s_yaw);
    if (err != ESP_OK) {
        yaw_cleanup_fault(generation, err, PROTOCOL_FAILURE_DEVICE_FAULT);
        return true;
    }
    const motion_transaction_result_t result = running ? MOTION_TRANSACTION_STOPPED : MOTION_TRANSACTION_CANCELLED;
    if (!yaw_finish(generation, result, PROTOCOL_FAILURE_NONE)) return false;
    if (result == MOTION_TRANSACTION_STOPPED) {
        ESP_LOGW(TAG, "yaw stopped; generation=%llu STEP LOW; EN unchanged; position UNKNOWN; restart/manual session zero required before absolute motion",
                 (unsigned long long)generation);
    } else {
        ESP_LOGI(TAG, "stop before STEP authorization; generation=%llu STEP LOW; EN unchanged",
                 (unsigned long long)generation);
    }
    return true;
}

static bool yaw_feedback_fail(uint64_t generation, yaw_feedback_reason_t reason)
{
    portENTER_CRITICAL(&s_lock);
    const bool claimed = yaw_advance_locked(generation, YAW_ADVANCE_FEEDBACK_FAILURE, 0) != 0;
    portEXIT_CRITICAL(&s_lock);
    if (!claimed) return false;
    const esp_err_t err = stepper_executor_stop(s_yaw);
    if (err != ESP_OK) {
        yaw_cleanup_fault(generation, err, PROTOCOL_FAILURE_DEVICE_FAULT);
    } else {
        s_feedback_failure = reason;
        ESP_LOGW(TAG, "%s%s; position UNKNOWN; no executor fault latch",
                 s_feedback.established ? "" : "feedback_reference_failed: ", yaw_feedback_reason_name(reason));
        yaw_finish(generation, MOTION_TRANSACTION_FEEDBACK_FAILED, PROTOCOL_FAILURE_DEVICE_FAULT);
    }
    return true;
}

static void yaw_begin_window(yaw_feedback_window_t *window)
{
    yaw_observer_snapshot_t sample = {0};
    yaw_observer_get_snapshot(&sample);
    yaw_feedback_window_begin(window, sample.sample_counter, esp_timer_get_time());
}

typedef enum { YAW_REFERENCE_WAIT, YAW_PRIMARY_START, YAW_BURST_WAIT, YAW_VERIFY_WAIT, YAW_CORRECTION_START } yaw_run_phase_t;

static void yaw_run_transaction(uint64_t generation, const protocol_yaw_motion_t *request,
                                int32_t delta_steps, int64_t deadline_us)
{
    bool arming = false;
    int64_t settle_deadline_us = 0;
    esp_err_t runtime_error = ESP_OK;
    yaw_run_phase_t phase = s_feedback.established ? YAW_PRIMARY_START : YAW_REFERENCE_WAIT;
    yaw_feedback_window_t window = {0};
    bool window_started = false;
    yaw_feedback_correction_t correction = {0};
    yaw_feedback_reason_t feedback_error = YAW_FEEDBACK_OK;
    uint32_t burst = 0, executor_ticket = 0;
    int32_t burst_steps = delta_steps;
    for (;;) {
        portENTER_CRITICAL(&s_lock);
        const bool owned = motion_transaction_matches(&s_transaction, generation);
        const bool stopped = motion_transaction_stop_requested(&s_transaction, generation);
        const bool reply_pending = owned && s_transaction.stop_replies_pending != 0;
        const bool referenced = s_transaction.reference == MOTION_REFERENCE_REFERENCED;
        const bool any_step_started = s_transaction.output_started;
        const bool timeout_owned = owned && s_transaction.timeout_committed &&
                                   s_transaction.phase == MOTION_TRANSACTION_CLEANUP;
        portEXIT_CRITICAL(&s_lock);
        if (!owned) return;
        if (timeout_owned) {
            yaw_cleanup_fault(generation, ESP_ERR_TIMEOUT, PROTOCOL_FAILURE_EXECUTION_TIMEOUT);
            return;
        }
        // Stop owns cancellation immediately, but its ACK must precede executor cleanup/result.
        if (reply_pending) {
            vTaskDelay(1);
            continue;
        }
        if (runtime_error != ESP_OK) {
            if (yaw_fault(generation, runtime_error, PROTOCOL_FAILURE_DEVICE_FAULT)) return;
            continue;
        }
        if (stopped) {
            if (yaw_stop(generation, any_step_started)) return;
            continue;
        }
        if (esp_timer_get_time() >= deadline_us) {
            if (phase == YAW_BURST_WAIT) {
                const esp_err_t terminal = stepper_executor_wait_burst(s_yaw, executor_ticket, 0);
                if (terminal == ESP_OK) {
                    portENTER_CRITICAL(&s_lock);
                    motion_transaction_reap_burst(&s_transaction, generation, burst);
                    portEXIT_CRITICAL(&s_lock);
                    // Pulse completion alone cannot bypass the feedback deadline.
                }
                if (terminal != ESP_OK && terminal != ESP_ERR_TIMEOUT) { runtime_error = terminal; continue; }
            }
            const motion_transaction_timeout_claim_t claimed = yaw_claim_timeout(generation);
            if (claimed == MOTION_TRANSACTION_TIMEOUT_STOP_WON) continue;
            if (claimed == MOTION_TRANSACTION_TIMEOUT_CLAIMED) {
                yaw_cleanup_fault(generation, ESP_ERR_TIMEOUT, PROTOCOL_FAILURE_EXECUTION_TIMEOUT);
            }
            return; // A different owner must not be cleaned up or published by this worker.
        }
        if (!referenced) {
            if (!arming) {
                portENTER_CRITICAL(&s_lock);
                const bool may_arm = yaw_advance_locked(generation, YAW_ADVANCE_ARM, 0) != 0;
                portEXIT_CRITICAL(&s_lock);
                if (!may_arm) continue;
                arming = true;
                runtime_error = stepper_executor_enable(s_yaw, true);
                settle_deadline_us = esp_timer_get_time() + (int64_t)YAW_ENABLE_SETTLE_MS * 1000;
            } else if (esp_timer_get_time() >= settle_deadline_us) {
                portENTER_CRITICAL(&s_lock);
                const bool committed = yaw_advance_locked(generation, YAW_ADVANCE_REFERENCE, 0) != 0;
                portEXIT_CRITICAL(&s_lock);
                if (committed) {
                    ESP_LOGI(TAG, "yaw open-loop reference committed; generation=%llu current_steps=0 after %d ms enable settle; external VM required, not verified",
                             (unsigned long long)generation, YAW_ENABLE_SETTLE_MS);
                }
            } else {
                vTaskDelay(1); // Observe Stop/deadline each tick; never wait while holding s_lock.
            }
            continue; // Reference commit and STEP authorization are distinct cancellation boundaries.
        }
        if (feedback_error != YAW_FEEDBACK_OK) {
            if (yaw_feedback_fail(generation, feedback_error)) return;
            continue;
        }
        if (phase == YAW_REFERENCE_WAIT || phase == YAW_VERIFY_WAIT) {
            if (!window_started) { yaw_begin_window(&window); window_started = true; }
            yaw_observer_snapshot_t sample = {0};
            yaw_observer_get_snapshot(&sample);
            int64_t median = 0;
            const yaw_feedback_reason_t measured = yaw_feedback_window_push(&window, &sample, esp_timer_get_time(), &median);
            if (measured == YAW_FEEDBACK_WAIT) { vTaskDelay(1); continue; }
            if (measured != YAW_FEEDBACK_OK) { feedback_error = measured; continue; }
            window_started = false;
            if (phase == YAW_REFERENCE_WAIT) {
                portENTER_CRITICAL(&s_lock);
                const bool committed = yaw_advance_locked(generation, YAW_ADVANCE_FEEDBACK_REFERENCE, 0) != 0;
                if (committed) {
                    s_feedback = (yaw_feedback_reference_t) { .established = true, .zero_count = median };
                    phase = YAW_PRIMARY_START;
                }
                portEXIT_CRITICAL(&s_lock);
                if (!committed) continue;
                ESP_LOGI(TAG, "feedback reference committed; count=%lld; observer boot reference unchanged", (long long)median);
                continue;
            }
            const double yaw = yaw_feedback_degrees(&s_feedback, median);
            const double error = request->target_deg - yaw;
            const yaw_feedback_decision_t decision = yaw_feedback_decide(&correction, error, &burst_steps);
            ESP_LOGI(TAG, "yaw verify: measured=%.3f target=%.3f error=%.3f correction_bursts=%u",
                     yaw, request->target_deg, error, correction.bursts);
            if (decision == YAW_FEEDBACK_SUCCESS) {
                portENTER_CRITICAL(&s_lock);
                const bool verified = yaw_advance_locked(generation, YAW_ADVANCE_VERIFY, 0) != 0;
                portEXIT_CRITICAL(&s_lock);
                if (verified && yaw_finish(generation, MOTION_TRANSACTION_COMPLETE, PROTOCOL_FAILURE_NONE)) return;
            } else if (decision == YAW_FEEDBACK_CORRECT) {
                if (arming && delta_steps == 0) feedback_error = YAW_FEEDBACK_NOT_CONVERGED;
                else {
                    portENTER_CRITICAL(&s_lock);
                    if (yaw_advance_locked(generation, YAW_ADVANCE_PHASE, 0)) phase = YAW_CORRECTION_START;
                    portEXIT_CRITICAL(&s_lock);
                }
            } else if (decision == YAW_FEEDBACK_FAIL) {
                feedback_error = YAW_FEEDBACK_NOT_CONVERGED;
            }
            continue;
        }
        if (phase == YAW_PRIMARY_START || phase == YAW_CORRECTION_START) {
            yaw_observer_snapshot_t sample = {0};
            yaw_observer_get_snapshot(&sample);
            feedback_error = yaw_feedback_health(&sample, esp_timer_get_time());
            if (feedback_error != YAW_FEEDBACK_OK) continue;
            if (phase == YAW_PRIMARY_START && delta_steps == 0) {
                portENTER_CRITICAL(&s_lock);
                if (yaw_advance_locked(generation, YAW_ADVANCE_PHASE, 0)) phase = YAW_VERIFY_WAIT;
                portEXIT_CRITICAL(&s_lock);
                continue;
            }
            const size_t pulses = (size_t)(burst_steps < 0 ? -burst_steps : burst_steps);
            if (phase == YAW_CORRECTION_START) {
                uint64_t waveform;
                runtime_error = stepper_executor_build_profile(pulses, yaw_pps(fmin(request->speed_dps, YAW_FEEDBACK_CORRECTION_DPS)),
                    YAW_START_PPS, YAW_MAX_RAMP_PULSES, s_periods, MOTION_CONTROLLER_MAX_PULSES, &waveform);
                if (runtime_error != ESP_OK) continue;
            }
            portENTER_CRITICAL(&s_lock);
            burst = yaw_advance_locked(generation, YAW_ADVANCE_BURST, burst_steps);
            if (burst) phase = YAW_BURST_WAIT;
            portEXIT_CRITICAL(&s_lock);
            if (!burst) continue;
            runtime_error = arming ? ESP_OK : stepper_executor_enable(s_yaw, true);
            if (runtime_error == ESP_OK) {
                runtime_error = stepper_executor_start_burst(s_yaw, burst_steps > 0 ? 0 : 1, s_periods, pulses, &executor_ticket);
            }
            if (runtime_error == ESP_OK) {
                ESP_LOGI(TAG, "yaw motion active: generation=%llu id=%s delta=%ld (%s yaw) requested=%.3f pps",
                          (unsigned long long)generation, request->motion_id, (long)burst_steps,
                          burst_steps > 0 ? "positive" : "negative", yaw_pps(request->speed_dps));
            }
        } else {
            const esp_err_t err = stepper_executor_wait_burst(s_yaw, executor_ticket, pdMS_TO_TICKS(10) + 1);
            if (err == ESP_OK) {
                portENTER_CRITICAL(&s_lock);
                const bool reaped = motion_transaction_reap_burst(&s_transaction, generation, burst);
                const bool may_verify = reaped && yaw_advance_locked(generation, YAW_ADVANCE_PHASE, 0);
                if (may_verify) phase = YAW_VERIFY_WAIT;
                portEXIT_CRITICAL(&s_lock);
                if (!reaped) return;
                if (!may_verify) continue;
                yaw_begin_window(&window);
                window_started = true;
            }
            if (err != ESP_OK && err != ESP_ERR_TIMEOUT) runtime_error = err;
        }
    }
}

static void yaw_worker(void *arg)
{
    (void)arg;
    for (;;) {
        // Notifications are wake hints only; identity/ACK readiness live under the lock.
        ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
        protocol_yaw_motion_t request;
        portENTER_CRITICAL(&s_lock);
        const uint64_t generation = s_transaction.active_generation;
        const bool ready = generation != 0 && s_transaction.acknowledged &&
                           s_transaction.phase == MOTION_TRANSACTION_PENDING;
        if (ready) request = s_request;
        const int32_t delta = s_delta_steps;
        const int64_t deadline = s_deadline_us;
        portEXIT_CRITICAL(&s_lock);
        if (ready) yaw_run_transaction(generation, &request, delta, deadline);
    }
}

esp_err_t motion_controller_init(const stepper_executor_config_t *yaw_config)
{
    if (!yaw_config || yaw_config->max_pulses < MOTION_CONTROLLER_MAX_PULSES || s_yaw) {
        return ESP_ERR_INVALID_ARG;
    }
    const esp_err_t err = stepper_executor_init(yaw_config, &s_yaw);
    if (err != ESP_OK) return err;
    // Boot cannot establish an energized reference; the first accepted motion arms it.
    motion_transaction_init(&s_transaction);
    s_feedback = (yaw_feedback_reference_t) {0};
    s_feedback_failure = YAW_FEEDBACK_OK;
    if (xTaskCreatePinnedToCore(yaw_worker, "yaw_motion", 4096, NULL,
                                tskIDLE_PRIORITY + 1, &s_task, xPortGetCoreID()) != pdPASS) {
        stepper_executor_enable(s_yaw, false);
        s_transaction.position_valid = false;
        s_transaction.fault = true;
        s_transaction.reference = MOTION_REFERENCE_FAULT;
        return ESP_ERR_NO_MEM;
    }
    ESP_LOGW(TAG, "yaw initialized; reference UNREFERENCED; EN HIGH; STEP LOW; waiting for commands");
    return ESP_OK;
}

protocol_accept_result_t motion_controller_request_yaw(const protocol_yaw_motion_t *motion,
                                                       uint64_t *ticket, void *context)
{
    (void)context;
    if (!motion || !ticket || !s_task || !isfinite(motion->target_deg) ||
        motion->target_deg < -360 || motion->target_deg > 360 ||
        !isfinite(motion->speed_dps) || motion->speed_dps <= 0 || motion->speed_dps > 720) {
        ESP_LOGW(TAG, "yaw refused: controller unavailable or invalid internal request");
        return PROTOCOL_REJECT_DEVICE_FAULT;
    }
    const int32_t target_steps = (int32_t)round(motion->target_deg * YAW_PULSES_PER_REV / 360.0);
    portENTER_CRITICAL(&s_lock);
    protocol_accept_result_t rejection = PROTOCOL_ACCEPTED;
    if (s_transaction.fault || s_transaction.last_generation == UINT64_MAX ||
        stepper_executor_state(s_yaw) == STEPPER_EXECUTOR_FAULT) rejection = PROTOCOL_REJECT_DEVICE_FAULT;
    else if (s_transaction.active_generation != 0) rejection = PROTOCOL_REJECT_BUSY;
    else if (s_transaction.reference != MOTION_REFERENCE_UNREFERENCED &&
             (s_transaction.reference != MOTION_REFERENCE_REFERENCED || !s_transaction.position_valid)) {
        rejection = PROTOCOL_REJECT_POSITION_UNKNOWN;
    }
    else if (stepper_executor_state(s_yaw) != STEPPER_EXECUTOR_READY &&
             stepper_executor_state(s_yaw) != STEPPER_EXECUTOR_STOPPED) rejection = PROTOCOL_REJECT_DEVICE_FAULT;
    if (rejection != PROTOCOL_ACCEPTED) {
        portEXIT_CRITICAL(&s_lock);
        return rejection;
    }
    const bool needs_reference = s_transaction.reference == MOTION_REFERENCE_UNREFERENCED;
    // Preflight against the zero that will be committed after settle, never the boot free position.
    const int32_t delta_steps = target_steps - (needs_reference ? 0 : s_transaction.current_steps);
    const uint64_t generation = motion_transaction_begin(&s_transaction, target_steps);
    const bool accepted = generation != 0;
    if (accepted) {
        s_request = *motion;
        s_delta_steps = delta_steps;
    }
    portEXIT_CRITICAL(&s_lock);
    if (!accepted) return PROTOCOL_REJECT_DEVICE_FAULT;
    const size_t pulses = (size_t)(delta_steps < 0 ? -delta_steps : delta_steps);
    // The unacknowledged reservation owns this buffer. No worker can start or overwrite it.
    uint64_t waveform_us = 0;
    const esp_err_t profile_err = stepper_executor_build_profile(pulses, yaw_pps(motion->speed_dps),
        YAW_START_PPS, YAW_MAX_RAMP_PULSES, s_periods, MOTION_CONTROLLER_MAX_PULSES, &waveform_us);
    uint32_t correction_periods[YAW_FEEDBACK_TOTAL_PULSES];
    uint64_t correction_us = 0;
    const esp_err_t correction_err = stepper_executor_build_profile(YAW_FEEDBACK_TOTAL_PULSES,
        yaw_pps(fmin(motion->speed_dps, YAW_FEEDBACK_CORRECTION_DPS)), YAW_START_PPS, 0,
        correction_periods, YAW_FEEDBACK_TOTAL_PULSES, &correction_us);
    if (profile_err != ESP_OK || correction_err != ESP_OK) {
        portENTER_CRITICAL(&s_lock);
        motion_transaction_abandon(&s_transaction, generation);
        portEXIT_CRITICAL(&s_lock);
        return PROTOCOL_REJECT_UNREPRESENTABLE;
    }
    // Each verification can have one extra hysteresis window; no iteration renews this budget.
    const uint64_t work_us = waveform_us + correction_us +
        2 * (1 + YAW_FEEDBACK_MAX_BURSTS) * YAW_FEEDBACK_WAIT_US +
        (needs_reference ? YAW_FEEDBACK_WAIT_US + (uint64_t)YAW_ENABLE_SETTLE_MS * 1000 : 0) +
        (1 + YAW_FEEDBACK_MAX_BURSTS) * 20000;
    const int64_t budget = (int64_t)(work_us + (work_us + 1) / 2) + YAW_WATCHDOG_OVERHEAD_US;
    portENTER_CRITICAL(&s_lock);
    s_watchdog_budget_us = budget;
    portEXIT_CRITICAL(&s_lock);
    *ticket = generation;
    if (accepted && motion->has_duration_ms) {
        ESP_LOGI(TAG, "duration_ms=%d is a budget only; pulse rate follows speed_dps", motion->duration_ms);
    }
    return PROTOCOL_ACCEPTED;
}

void motion_controller_motion_replied(uint64_t ticket, bool sent, void *context)
{
    (void)context;
    bool wake = false;
    const int64_t now = esp_timer_get_time();
    portENTER_CRITICAL(&s_lock);
    if (sent) {
        wake = motion_transaction_acknowledge(&s_transaction, ticket);
        if (wake) s_deadline_us = now + s_watchdog_budget_us;
    } else {
        motion_transaction_abandon(&s_transaction, ticket);
    }
    portEXIT_CRITICAL(&s_lock);
    if (wake) xTaskNotifyGive(s_task);
}

protocol_accept_result_t motion_controller_request_stop(uint64_t *ticket, void *context)
{
    (void)context;
    if (!s_task || !ticket) return PROTOCOL_REJECT_DEVICE_FAULT;
    portENTER_CRITICAL(&s_lock);
    const uint64_t generation = s_transaction.active_generation;
    const bool bound = motion_transaction_request_stop(&s_transaction, generation);
    portEXIT_CRITICAL(&s_lock);
    *ticket = bound ? generation : 0;
    ESP_LOGI(TAG, "stop received / accepted; generation=%llu", (unsigned long long)generation);
    return PROTOCOL_ACCEPTED;
}

void motion_controller_stop_replied(uint64_t ticket, bool sent, void *context)
{
    (void)context;
    (void)sent; // A failed Stop ACK does not undo a safety cancellation.
    portENTER_CRITICAL(&s_lock);
    const bool wake = motion_transaction_stop_replied(&s_transaction, ticket);
    portEXIT_CRITICAL(&s_lock);
    if (wake) xTaskNotifyGive(s_task);
}
