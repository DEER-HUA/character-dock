#pragma once

#include "yaw_observer.h"

// Prototype provisional tuning, not product precision or final safety parameters.
#define YAW_FEEDBACK_MAX_AGE_US 150000
#define YAW_FEEDBACK_WAIT_US 500000
#define YAW_FEEDBACK_WINDOW_SPAN_US 100000
#define YAW_FEEDBACK_WINDOW_PP 2
#define YAW_FEEDBACK_SUCCESS_DEG 0.5
#define YAW_FEEDBACK_TRIGGER_DEG 0.6
#define YAW_FEEDBACK_SINGLE_PULSES 18
#define YAW_FEEDBACK_TOTAL_PULSES 44
#define YAW_FEEDBACK_MAX_BURSTS 3
#define YAW_FEEDBACK_MIN_PULSES 2
#define YAW_FEEDBACK_IMPROVEMENT_DEG (2.0 * 360.0 / 4096.0)
#define YAW_FEEDBACK_CORRECTION_DPS 9.0

typedef enum {
    YAW_FEEDBACK_OK, YAW_FEEDBACK_WAIT, YAW_FEEDBACK_UNAVAILABLE,
    YAW_FEEDBACK_DISCONTINUITY, YAW_FEEDBACK_STALE, YAW_FEEDBACK_WINDOW_TIMEOUT,
    YAW_FEEDBACK_NOT_CONVERGED,
} yaw_feedback_reason_t;

typedef struct { bool established; int64_t zero_count; } yaw_feedback_reference_t;
typedef struct {
    uint64_t barrier, last_seq;
    int64_t deadline_us, counts[3], times[3];
    unsigned size;
} yaw_feedback_window_t;
typedef struct {
    unsigned bursts, total_pulses, reversals, band_rechecks;
    int last_direction;
    double previous_error;
    bool awaiting_improvement;
} yaw_feedback_correction_t;
typedef enum { YAW_FEEDBACK_SUCCESS, YAW_FEEDBACK_RECHECK, YAW_FEEDBACK_CORRECT, YAW_FEEDBACK_FAIL } yaw_feedback_decision_t;

yaw_feedback_reason_t yaw_feedback_health(const yaw_observer_snapshot_t *sample, int64_t now_us);
void yaw_feedback_window_begin(yaw_feedback_window_t *window, uint64_t barrier, int64_t now_us);
yaw_feedback_reason_t yaw_feedback_window_push(yaw_feedback_window_t *window,
    const yaw_observer_snapshot_t *sample, int64_t now_us, int64_t *median_count);
double yaw_feedback_degrees(const yaw_feedback_reference_t *reference, int64_t count);
yaw_feedback_decision_t yaw_feedback_decide(yaw_feedback_correction_t *correction,
    double error_deg, int32_t *steps);
const char *yaw_feedback_reason_name(yaw_feedback_reason_t reason);
