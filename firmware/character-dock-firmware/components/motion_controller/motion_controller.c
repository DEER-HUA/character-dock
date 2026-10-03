#include "motion_controller.h"
#include "motion_transaction.h"

#include <math.h>
#include <stdint.h>
#include "esp_log.h"
#include "freertos/task.h"

#define YAW_PULSES_PER_REV 3200
#define YAW_START_PPS 160.0
#define YAW_MAX_RAMP_PULSES 200
// Match the unchanged executor's 10 us HIGH / 15-bit LOW duration contract.
#define YAW_STEP_HIGH_US 10
#define YAW_MAX_PERIOD_US (32767 + YAW_STEP_HIGH_US)

static const char *TAG = "motion_controller";
static stepper_executor_t *s_yaw;
static TaskHandle_t s_task;
static portMUX_TYPE s_lock = portMUX_INITIALIZER_UNLOCKED;
static uint32_t s_periods[MOTION_CONTROLLER_MAX_PULSES];
// State and request are protected by short critical sections, never across executor calls.
static motion_transaction_state_t s_transaction;
static protocol_yaw_motion_t s_request;
static int32_t s_delta_steps;

static double yaw_pps(double speed_dps)
{
    return speed_dps * ((double)YAW_PULSES_PER_REV / 360.0);
}

static bool yaw_speed_representable(double speed_dps)
{
    const double pps = yaw_pps(speed_dps);
    const double period = 1000000.0 / fmin(pps, YAW_START_PPS);
    return isfinite(period) && round(period) <= YAW_MAX_PERIOD_US &&
           round(1000000.0 / pps) > YAW_STEP_HIGH_US;
}

static void yaw_prepare_profile(size_t pulses, double speed_dps)
{
    // Reuse the tested linear-in-pulse ramp and mirrored deceleration, up to 200 pulses.
    const size_t ramp = pulses / 4 < YAW_MAX_RAMP_PULSES ? pulses / 4 : YAW_MAX_RAMP_PULSES;
    const double peak = yaw_pps(speed_dps);
    const double start = fmin(peak, YAW_START_PPS);
    for (size_t i = 0; i < pulses; ++i) {
        double pps = peak;
        if (ramp >= 2 && (i < ramp || i >= pulses - ramp)) {
            const size_t ramp_index = i < ramp ? i : pulses - 1 - i;
            pps = start + (peak - start) * (double)ramp_index / (double)(ramp - 1);
        }
        s_periods[i] = (uint32_t)round(1000000.0 / pps);
    }
}

static bool yaw_claim_cleanup(uint64_t generation)
{
    portENTER_CRITICAL(&s_lock);
    const bool claimed = motion_transaction_claim_cleanup(&s_transaction, generation);
    portEXIT_CRITICAL(&s_lock);
    return claimed;
}

static bool yaw_finish(uint64_t generation, motion_transaction_result_t result)
{
    portENTER_CRITICAL(&s_lock);
    const bool finished = motion_transaction_finish(&s_transaction, generation, result);
    const int32_t current_steps = s_transaction.current_steps;
    portEXIT_CRITICAL(&s_lock);
    if (finished && result == MOTION_TRANSACTION_COMPLETE) {
        ESP_LOGI(TAG, "yaw transaction complete; generation=%llu session position=%ld steps (open-loop estimate)",
                 (unsigned long long)generation, (long)current_steps);
    }
    return finished;
}

static void yaw_cleanup_fault(uint64_t generation, esp_err_t err)
{
    portENTER_CRITICAL(&s_lock);
    const bool owned = motion_transaction_matches(&s_transaction, generation) &&
                       s_transaction.phase == MOTION_TRANSACTION_CLEANUP;
    portEXIT_CRITICAL(&s_lock);
    if (!owned) return;
    const esp_err_t stop_err = stepper_executor_stop(s_yaw);
    const esp_err_t disable_err = stepper_executor_enable(s_yaw, false);
    yaw_finish(generation, MOTION_TRANSACTION_FAULT);
    ESP_LOGE(TAG, "executor fault=%s; position UNKNOWN; cleanup STEP=%s EN=%s",
             esp_err_to_name(err), esp_err_to_name(stop_err), esp_err_to_name(disable_err));
}

static void yaw_fault(uint64_t generation, esp_err_t err)
{
    if (yaw_claim_cleanup(generation)) yaw_cleanup_fault(generation, err);
}

static void yaw_stop(uint64_t generation, bool running)
{
    // This claim also guards hardware side effects; stale cleanup never touches a new RMT job.
    if (!yaw_claim_cleanup(generation)) return;
    const bool completed = running && stepper_executor_wait(s_yaw, 0) == ESP_OK;
    const esp_err_t err = stepper_executor_stop(s_yaw);
    if (err != ESP_OK) {
        yaw_cleanup_fault(generation, err);
        return;
    }
    const motion_transaction_result_t result = completed ? MOTION_TRANSACTION_COMPLETE :
        running ? MOTION_TRANSACTION_STOPPED : MOTION_TRANSACTION_CANCELLED;
    if (!yaw_finish(generation, result)) return;
    if (result == MOTION_TRANSACTION_STOPPED) {
        ESP_LOGW(TAG, "yaw stopped; generation=%llu STEP LOW; EN unchanged; position UNKNOWN; restart/manual session zero required before absolute motion",
                 (unsigned long long)generation);
    } else {
        ESP_LOGI(TAG, "stop before start or after completion; generation=%llu STEP LOW; EN unchanged",
                 (unsigned long long)generation);
    }
}

static void yaw_worker(void *arg)
{
    bool running = false;
    uint64_t generation = 0;
    for (;;) {
        if (!running) {
            // Notifications are wake hints only. Their age/count carries no command semantics.
            ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
            protocol_yaw_motion_t request;
            int32_t delta_steps = 0;
            int32_t target_steps = 0;
            portENTER_CRITICAL(&s_lock);
            generation = s_transaction.active_generation;
            const bool start = generation != 0 && s_transaction.phase == MOTION_TRANSACTION_PENDING;
            if (start) {
                request = s_request;
                delta_steps = s_delta_steps;
                target_steps = s_transaction.target_steps;
            }
            const bool stopped = motion_transaction_stop_requested(&s_transaction, generation);
            portEXIT_CRITICAL(&s_lock);
            if (!start) continue;
            if (stopped) {
                yaw_stop(generation, false);
                continue;
            }
            const size_t pulses = (size_t)(delta_steps < 0 ? -delta_steps : delta_steps);
            yaw_prepare_profile(pulses, request.speed_dps);
            portENTER_CRITICAL(&s_lock);
            const bool may_run = motion_transaction_mark_running(&s_transaction, generation);
            portEXIT_CRITICAL(&s_lock);
            if (!may_run) {
                yaw_stop(generation, false);
                continue;
            }
            esp_err_t err = stepper_executor_enable(s_yaw, true);
            if (err == ESP_OK) {
                // Tested forward=DIR LOW / reverse=DIR HIGH, without left/right semantics.
                err = stepper_executor_start(s_yaw, delta_steps > 0 ? 0 : 1, s_periods, pulses);
            }
            if (err != ESP_OK) {
                yaw_fault(generation, err);
                continue;
            }
            running = true;
            ESP_LOGI(TAG, "yaw motion active: generation=%llu id=%s target=%ld delta=%ld (%s yaw) requested=%.3f pps",
                     (unsigned long long)generation, request.motion_id, (long)target_steps, (long)delta_steps,
                     delta_steps > 0 ? "positive" : "negative", yaw_pps(request.speed_dps));
        }
        if (running) {
            portENTER_CRITICAL(&s_lock);
            const bool stopped = motion_transaction_stop_requested(&s_transaction, generation);
            portEXIT_CRITICAL(&s_lock);
            if (stopped) {
                yaw_stop(generation, true);
                running = false;
                continue;
            }
            const esp_err_t err = stepper_executor_wait(s_yaw, pdMS_TO_TICKS(10));
            if (err == ESP_OK) {
                if (yaw_claim_cleanup(generation)) yaw_finish(generation, MOTION_TRANSACTION_COMPLETE);
                running = false;
            } else if (err != ESP_ERR_TIMEOUT) {
                yaw_fault(generation, err);
                running = false;
            }
        }
    }
}

esp_err_t motion_controller_init(const stepper_executor_config_t *yaw_config)
{
    if (!yaw_config || yaw_config->max_pulses < MOTION_CONTROLLER_MAX_PULSES || s_yaw) {
        return ESP_ERR_INVALID_ARG;
    }
    const esp_err_t err = stepper_executor_init(yaw_config, &s_yaw);
    if (err != ESP_OK) return err;
    // Software session zero only, no physical absolute zero or homing feedback.
    motion_transaction_init(&s_transaction);
    if (xTaskCreatePinnedToCore(yaw_worker, "yaw_motion", 4096, NULL,
                                tskIDLE_PRIORITY + 1, &s_task, xPortGetCoreID()) != pdPASS) {
        stepper_executor_enable(s_yaw, false);
        s_transaction.position_valid = false;
        s_transaction.fault = true;
        return ESP_ERR_NO_MEM;
    }
    ESP_LOGW(TAG, "yaw initialized; session temporary zero=0 steps; EN HIGH; waiting for commands");
    return ESP_OK;
}

bool motion_controller_request_yaw(const protocol_yaw_motion_t *motion, void *context)
{
    if (!motion || !s_task || !isfinite(motion->target_deg) ||
        motion->target_deg < -360 || motion->target_deg > 360 ||
        !isfinite(motion->speed_dps) || motion->speed_dps <= 0 || motion->speed_dps > 720) {
        ESP_LOGW(TAG, "yaw refused: controller unavailable or invalid internal request");
        return false;
    }
    const int32_t target_steps = (int32_t)round(motion->target_deg * YAW_PULSES_PER_REV / 360.0);
    const bool speed_representable = yaw_speed_representable(motion->speed_dps);
    portENTER_CRITICAL(&s_lock);
    if (!s_transaction.position_valid || s_transaction.fault || s_transaction.active_generation != 0) {
        const bool unknown = !s_transaction.position_valid;
        portEXIT_CRITICAL(&s_lock);
        ESP_LOGW(TAG, "yaw refused: %s; V0.1 has no matching error code",
                 unknown ? "position UNKNOWN (restart/manual session zero required)" : "transaction active or executor fault");
        return false;
    }
    const int32_t delta_steps = target_steps - s_transaction.current_steps;
    if (delta_steps != 0 && !speed_representable) {
        portEXIT_CRITICAL(&s_lock);
        ESP_LOGW(TAG, "yaw refused: speed cannot fit existing RMT period format; no clamp or borrowed protocol error");
        return false;
    }
    if (delta_steps == 0) {
        portEXIT_CRITICAL(&s_lock);
        ESP_LOGI(TAG, "yaw accepted id=%s: already at target=%ld steps; no STEP output",
                 motion->motion_id, (long)target_steps);
        return true;
    }
    const uint64_t generation = motion_transaction_begin(&s_transaction, target_steps);
    const bool accepted = generation != 0;
    if (accepted) {
        s_request = *motion;
        s_delta_steps = delta_steps;
    }
    portEXIT_CRITICAL(&s_lock);
    if (accepted) xTaskNotifyGive(s_task);
    if (accepted && motion->has_duration_ms) {
        ESP_LOGI(TAG, "duration_ms=%d is a budget only; pulse rate follows speed_dps", motion->duration_ms);
    }
    return accepted;
}

bool motion_controller_request_stop(void *context)
{
    if (!s_task) return false;
    portENTER_CRITICAL(&s_lock);
    const uint64_t generation = s_transaction.active_generation;
    motion_transaction_request_stop(&s_transaction, generation);
    portEXIT_CRITICAL(&s_lock);
    // An idle stop is accepted but never attaches to a future transaction.
    xTaskNotifyGive(s_task);
    ESP_LOGI(TAG, "stop received / accepted; generation=%llu", (unsigned long long)generation);
    return true;
}
