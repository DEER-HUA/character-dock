#include "motion_controller.h"

#include <math.h>
#include <stdint.h>
#include "esp_log.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

#define YAW_PULSES_PER_REV 3200
#define YAW_START_PPS 160.0
#define YAW_MAX_RAMP_PULSES 200
// Match the unchanged executor's 10 us HIGH / 15-bit LOW duration contract.
#define YAW_STEP_HIGH_US 10
#define YAW_MAX_PERIOD_US (32767 + YAW_STEP_HIGH_US)
#define NOTIFY_MOTION 1U
#define NOTIFY_STOP 2U
#define NOTIFY_ALL (NOTIFY_MOTION | NOTIFY_STOP)

static const char *TAG = "motion_controller";
static stepper_executor_t *s_yaw;
static TaskHandle_t s_task;
static SemaphoreHandle_t s_lock;
static uint32_t s_periods[MOTION_CONTROLLER_MAX_PULSES];
// Protected by s_lock. current_steps is meaningful only when position_valid is true.
static int32_t s_current_steps;
static bool s_position_valid;
static bool s_active;
static bool s_fault;
static protocol_yaw_motion_t s_request;
static int32_t s_target_steps;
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

static void yaw_complete(int32_t target_steps)
{
    xSemaphoreTake(s_lock, portMAX_DELAY);
    // Only called after wait() confirms normal transaction completion.
    s_current_steps = target_steps;
    s_active = false;
    xSemaphoreGive(s_lock);
    ESP_LOGI(TAG, "yaw transaction complete; session position=%ld steps (open-loop estimate)",
             (long)target_steps);
}

static void yaw_cancel(bool invalidate, bool fault)
{
    xSemaphoreTake(s_lock, portMAX_DELAY);
    s_active = false;
    if (invalidate) s_position_valid = false;
    if (fault) s_fault = true;
    xSemaphoreGive(s_lock);
}

static void yaw_fault(esp_err_t err)
{
    yaw_cancel(true, true);
    const esp_err_t stop_err = stepper_executor_stop(s_yaw);
    const esp_err_t disable_err = stepper_executor_enable(s_yaw, false);
    ESP_LOGE(TAG, "executor fault=%s; position UNKNOWN; cleanup STEP=%s EN=%s",
             esp_err_to_name(err), esp_err_to_name(stop_err), esp_err_to_name(disable_err));
}

static void yaw_worker(void *arg)
{
    bool running = false;
    int32_t target_steps = 0;
    for (;;) {
        uint32_t bits = 0;
        xTaskNotifyWait(0, NOTIFY_ALL, &bits, running ? 0 : portMAX_DELAY);
        if (bits & NOTIFY_STOP) {
            // Account for an already completed transaction, never a partial pulse count.
            if (running && stepper_executor_wait(s_yaw, 0) == ESP_OK) {
                yaw_complete(target_steps);
                running = false;
            }
            yaw_cancel(running, false);
            const esp_err_t err = stepper_executor_stop(s_yaw);
            if (err != ESP_OK) {
                yaw_fault(err);
            } else if (running) {
                ESP_LOGW(TAG, "yaw stopped; STEP LOW; EN unchanged; position UNKNOWN; restart/manual session zero required before absolute motion");
            } else {
                ESP_LOGI(TAG, "stop before start or after completion; STEP LOW; EN unchanged");
            }
            running = false;
            continue;
        }
        if (!running && (bits & NOTIFY_MOTION)) {
            protocol_yaw_motion_t request;
            int32_t delta_steps = 0;
            xSemaphoreTake(s_lock, portMAX_DELAY);
            const bool start = s_active;
            if (start) {
                request = s_request;
                target_steps = s_target_steps;
                delta_steps = s_delta_steps;
            }
            xSemaphoreGive(s_lock);
            if (!start) continue;
            const size_t pulses = (size_t)(delta_steps < 0 ? -delta_steps : delta_steps);
            yaw_prepare_profile(pulses, request.speed_dps);
            uint32_t during_prepare = 0;
            xTaskNotifyWait(0, NOTIFY_ALL, &during_prepare, 0);
            if (during_prepare & NOTIFY_STOP) {
                yaw_cancel(false, false);
                const esp_err_t err = stepper_executor_stop(s_yaw);
                if (err != ESP_OK) yaw_fault(err);
                ESP_LOGI(TAG, "accepted motion cancelled before STEP output");
                continue;
            }
            esp_err_t err = stepper_executor_enable(s_yaw, true);
            if (err == ESP_OK) {
                // Tested forward=DIR LOW / reverse=DIR HIGH, without left/right semantics.
                err = stepper_executor_start(s_yaw, delta_steps > 0 ? 0 : 1, s_periods, pulses);
            }
            if (err != ESP_OK) {
                yaw_fault(err);
                continue;
            }
            running = true;
            ESP_LOGI(TAG, "yaw motion active: id=%s target=%ld delta=%ld (%s yaw) requested=%.3f pps",
                     request.motion_id, (long)target_steps, (long)delta_steps,
                     delta_steps > 0 ? "positive" : "negative", yaw_pps(request.speed_dps));
        }
        if (running) {
            const esp_err_t err = stepper_executor_wait(s_yaw, pdMS_TO_TICKS(10));
            if (err == ESP_OK) {
                yaw_complete(target_steps);
                running = false;
            } else if (err != ESP_ERR_TIMEOUT) {
                yaw_fault(err);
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
    s_lock = xSemaphoreCreateMutex();
    if (!s_lock) return ESP_ERR_NO_MEM;
    const esp_err_t err = stepper_executor_init(yaw_config, &s_yaw);
    if (err != ESP_OK) {
        vSemaphoreDelete(s_lock);
        s_lock = NULL;
        return err;
    }
    // Software session zero only, no physical absolute zero or homing feedback.
    s_current_steps = 0;
    s_position_valid = true;
    s_active = false;
    s_fault = false;
    if (xTaskCreatePinnedToCore(yaw_worker, "yaw_motion", 4096, NULL,
                                tskIDLE_PRIORITY + 1, &s_task, xPortGetCoreID()) != pdPASS) {
        stepper_executor_enable(s_yaw, false);
        s_position_valid = false;
        s_fault = true;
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
    if (xSemaphoreTake(s_lock, 0) != pdTRUE) {
        ESP_LOGW(TAG, "yaw refused: state locked; no request queued");
        return false;
    }
    if (!s_position_valid || s_fault || s_active) {
        const bool unknown = !s_position_valid;
        xSemaphoreGive(s_lock);
        ESP_LOGW(TAG, "yaw refused: %s; V0.1 has no matching error code",
                 unknown ? "position UNKNOWN (restart/manual session zero required)" : "transaction active or executor fault");
        return false;
    }
    const int32_t target_steps = (int32_t)round(motion->target_deg * YAW_PULSES_PER_REV / 360.0);
    const int32_t delta_steps = target_steps - s_current_steps;
    if (delta_steps != 0 && !yaw_speed_representable(motion->speed_dps)) {
        xSemaphoreGive(s_lock);
        ESP_LOGW(TAG, "yaw refused: speed cannot fit existing RMT period format; no clamp or borrowed protocol error");
        return false;
    }
    if (delta_steps == 0) {
        xSemaphoreGive(s_lock);
        ESP_LOGI(TAG, "yaw accepted id=%s: already at target=%ld steps; no STEP output",
                 motion->motion_id, (long)target_steps);
        return true;
    }
    s_request = *motion;
    s_target_steps = target_steps;
    s_delta_steps = delta_steps;
    s_active = true;
    const bool accepted = xTaskNotify(s_task, NOTIFY_MOTION, eSetBits) == pdPASS;
    if (!accepted) s_active = false;
    xSemaphoreGive(s_lock);
    if (accepted && motion->has_duration_ms) {
        ESP_LOGI(TAG, "duration_ms=%d is a budget only; pulse rate follows speed_dps", motion->duration_ms);
    }
    return accepted;
}

bool motion_controller_request_stop(void *context)
{
    const bool accepted = s_task && xTaskNotify(s_task, NOTIFY_STOP, eSetBits) == pdPASS;
    if (accepted) ESP_LOGI(TAG, "stop received / accepted");
    return accepted;
}
