#include "yaw_feedback.h"

#include <math.h>
#include <string.h>

yaw_feedback_reason_t yaw_feedback_health(const yaw_observer_snapshot_t *s, int64_t now)
{
    if (!s || !s->initialized || !s->available || !s->sample_valid ||
        s->health != YAW_OBSERVER_READY || !s->md || s->ml || s->mh) return YAW_FEEDBACK_UNAVAILABLE;
    if (!s->continuity_valid) return YAW_FEEDBACK_DISCONTINUITY;
    if (!s->sample_counter || s->sample_time_us < 0 || now < s->sample_time_us ||
        now - s->sample_time_us > YAW_FEEDBACK_MAX_AGE_US) return YAW_FEEDBACK_STALE;
    return YAW_FEEDBACK_OK;
}

void yaw_feedback_window_begin(yaw_feedback_window_t *w, uint64_t barrier, int64_t now)
{
    *w = (yaw_feedback_window_t) { .barrier = barrier, .last_seq = barrier,
                                  .deadline_us = now + YAW_FEEDBACK_WAIT_US };
}

yaw_feedback_reason_t yaw_feedback_window_push(yaw_feedback_window_t *w,
    const yaw_observer_snapshot_t *s, int64_t now, int64_t *median)
{
    yaw_feedback_reason_t reason = yaw_feedback_health(s, now);
    if (reason != YAW_FEEDBACK_OK) return reason;
    if (now >= w->deadline_us) return YAW_FEEDBACK_WINDOW_TIMEOUT;
    // A read already in flight can publish S+1. The sequential producer's S+2 cannot
    // start before that publication; discard S+1 even if its end timestamp is new.
    if (s->sample_counter <= w->barrier || s->sample_counter - w->barrier < 2 ||
        s->sample_counter <= w->last_seq) return YAW_FEEDBACK_WAIT;
    if (w->size && s->sample_time_us <= w->times[w->size - 1]) return YAW_FEEDBACK_STALE;
    w->last_seq = s->sample_counter;
    if (w->size == 3) {
        memmove(w->counts, w->counts + 1, 2 * sizeof(w->counts[0]));
        memmove(w->times, w->times + 1, 2 * sizeof(w->times[0]));
        w->size = 2;
    }
    w->counts[w->size] = s->canonical_yaw_counts;
    w->times[w->size++] = s->sample_time_us;
    if (w->size < 3 || w->times[2] - w->times[0] < YAW_FEEDBACK_WINDOW_SPAN_US) return YAW_FEEDBACK_WAIT;
    int64_t a = w->counts[0], b = w->counts[1], c = w->counts[2], t;
    if (a > b) { t = a; a = b; b = t; }
    if (b > c) { t = b; b = c; c = t; }
    if (a > b) { t = a; a = b; b = t; }
    if (c - a > YAW_FEEDBACK_WINDOW_PP) return YAW_FEEDBACK_WAIT;
    *median = b;
    return YAW_FEEDBACK_OK;
}

double yaw_feedback_degrees(const yaw_feedback_reference_t *reference, int64_t count)
{
    return (double)(count - reference->zero_count) * (360.0 / 4096.0);
}

yaw_feedback_decision_t yaw_feedback_decide(yaw_feedback_correction_t *c, double error, int32_t *steps)
{
    *steps = 0;
    if (!isfinite(error)) return YAW_FEEDBACK_FAIL;
    const double magnitude = fabs(error);
    if (magnitude <= YAW_FEEDBACK_SUCCESS_DEG) return YAW_FEEDBACK_SUCCESS;
    if (c->awaiting_improvement) {
        c->awaiting_improvement = false;
        if (c->previous_error - magnitude < YAW_FEEDBACK_IMPROVEMENT_DEG) return YAW_FEEDBACK_FAIL;
    }
    if (magnitude <= YAW_FEEDBACK_TRIGGER_DEG) {
        return c->band_rechecks++ == 0 ? YAW_FEEDBACK_RECHECK : YAW_FEEDBACK_FAIL;
    }
    c->band_rechecks = 0;
    if (c->bursts >= YAW_FEEDBACK_MAX_BURSTS || c->total_pulses >= YAW_FEEDBACK_TOTAL_PULSES) return YAW_FEEDBACK_FAIL;
    const int direction = error > 0 ? 1 : -1;
    if (c->last_direction && direction != c->last_direction && ++c->reversals > 1) return YAW_FEEDBACK_FAIL;
    // Clamp in degrees before converting, avoiding overflow on an implausible reading.
    double estimated_steps = magnitude * (3200.0 / 360.0);
    if (estimated_steps > YAW_FEEDBACK_SINGLE_PULSES) estimated_steps = YAW_FEEDBACK_SINGLE_PULSES;
    unsigned n = (unsigned)round(estimated_steps);
    const unsigned remaining = YAW_FEEDBACK_TOTAL_PULSES - c->total_pulses;
    if (n > remaining) n = remaining;
    if (n < YAW_FEEDBACK_MIN_PULSES) return YAW_FEEDBACK_FAIL;
    ++c->bursts;
    c->total_pulses += n;
    c->last_direction = direction;
    c->previous_error = magnitude;
    c->awaiting_improvement = true;
    *steps = direction * (int32_t)n;
    return YAW_FEEDBACK_CORRECT;
}

const char *yaw_feedback_reason_name(yaw_feedback_reason_t reason)
{
    switch (reason) {
    case YAW_FEEDBACK_OK: return "feedback_ok";
    case YAW_FEEDBACK_WAIT: return "feedback_wait";
    case YAW_FEEDBACK_DISCONTINUITY: return "feedback_discontinuity";
    case YAW_FEEDBACK_STALE: return "feedback_stale";
    case YAW_FEEDBACK_WINDOW_TIMEOUT: return "feedback_window_timeout";
    case YAW_FEEDBACK_NOT_CONVERGED: return "feedback_not_converged";
    default: return "feedback_unavailable";
    }
}
