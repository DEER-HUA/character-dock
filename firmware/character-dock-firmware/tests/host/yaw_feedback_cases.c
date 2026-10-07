#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <string.h>
#include "yaw_feedback.h"

static yaw_observer_snapshot_t sample(uint64_t seq, int64_t time, int64_t count)
{
    return (yaw_observer_snapshot_t) { .initialized = true, .available = true,
        .sample_valid = true, .continuity_valid = true, .health = YAW_OBSERVER_READY,
        .md = true, .sample_counter = seq, .sample_time_us = time, .canonical_yaw_counts = count };
}

int main(int argc, char **argv)
{
    assert(argc == 2);
    const char *name = argv[1];
    yaw_feedback_window_t w;
    int64_t median = 0;
    yaw_observer_snapshot_t s = sample(10, 0, 900);
    yaw_feedback_window_begin(&w, 10, 0);
    if (!strcmp(name, "barrier") || !strcmp(name, "repeat") || !strcmp(name, "wrap")) {
        s = sample(11, 50000, 12345);
        assert(yaw_feedback_window_push(&w, &s, 50000, &median) == YAW_FEEDBACK_WAIT && w.size == 0);
        s = sample(12, 100000, 4095);
        assert(yaw_feedback_window_push(&w, &s, 100000, &median) == YAW_FEEDBACK_WAIT && w.size == 1);
        assert(yaw_feedback_window_push(&w, &s, 110000, &median) == YAW_FEEDBACK_WAIT && w.size == 1);
        s = sample(13, 150000, 4096);
        assert(yaw_feedback_window_push(&w, &s, 150000, &median) == YAW_FEEDBACK_WAIT);
        s = sample(14, 200000, 4097);
        assert(yaw_feedback_window_push(&w, &s, 200000, &median) == YAW_FEEDBACK_OK && median == 4096);
    } else if (!strcmp(name, "stale")) {
        assert(yaw_feedback_health(&s, 150001) == YAW_FEEDBACK_STALE);
    } else if (!strcmp(name, "future")) {
        s.sample_time_us = 1;
        assert(yaw_feedback_health(&s, 0) == YAW_FEEDBACK_STALE);
    } else if (!strcmp(name, "continuity")) {
        s.continuity_valid = false;
        assert(yaw_feedback_health(&s, 0) == YAW_FEEDBACK_DISCONTINUITY);
    } else if (!strcmp(name, "magnet")) {
        s.ml = true; assert(yaw_feedback_health(&s, 0) == YAW_FEEDBACK_UNAVAILABLE);
        s.ml = false; s.mh = true; assert(yaw_feedback_health(&s, 0) == YAW_FEEDBACK_UNAVAILABLE);
        s.mh = false; s.md = false; assert(yaw_feedback_health(&s, 0) == YAW_FEEDBACK_UNAVAILABLE);
    } else if (!strcmp(name, "timeout")) {
        s = sample(30, 500000, 0);
        assert(yaw_feedback_window_push(&w, &s, 500000, &median) == YAW_FEEDBACK_WINDOW_TIMEOUT);
    } else if (!strcmp(name, "span")) {
        for (int i = 0; i < 3; ++i) { s = sample(12 + i, (i + 1) * 1000, 1);
            assert(yaw_feedback_window_push(&w, &s, s.sample_time_us, &median) == YAW_FEEDBACK_WAIT); }
    } else if (!strcmp(name, "zero")) {
        const yaw_feedback_reference_t r = { .established = true, .zero_count = 1000 };
        assert(yaw_feedback_degrees(&r, 1000) == 0);
        assert(yaw_feedback_degrees(&r, 1512) == 45);
    } else {
        yaw_feedback_correction_t c = {0};
        int32_t steps;
        if (!strcmp(name, "conversion")) {
            assert(yaw_feedback_decide(&c, 0.8, &steps) == YAW_FEEDBACK_CORRECT && steps == 7);
            c = (yaw_feedback_correction_t) {0};
            assert(yaw_feedback_decide(&c, -0.8, &steps) == YAW_FEEDBACK_CORRECT && steps == -7);
        } else if (!strcmp(name, "budget")) {
            assert(yaw_feedback_decide(&c, 20, &steps) == YAW_FEEDBACK_CORRECT && steps == 18);
            assert(yaw_feedback_decide(&c, 18, &steps) == YAW_FEEDBACK_CORRECT && steps == 18);
            assert(yaw_feedback_decide(&c, 16, &steps) == YAW_FEEDBACK_CORRECT && steps == 8);
            assert(c.total_pulses == 44);
            assert(yaw_feedback_decide(&c, 14, &steps) == YAW_FEEDBACK_FAIL);
        } else if (!strcmp(name, "retries")) {
            assert(yaw_feedback_decide(&c, 2, &steps) == YAW_FEEDBACK_CORRECT);
            assert(yaw_feedback_decide(&c, 1.6, &steps) == YAW_FEEDBACK_CORRECT);
            assert(yaw_feedback_decide(&c, 1.2, &steps) == YAW_FEEDBACK_CORRECT);
            assert(yaw_feedback_decide(&c, 0.8, &steps) == YAW_FEEDBACK_FAIL && c.bursts == 3);
        } else if (!strcmp(name, "improvement")) {
            assert(yaw_feedback_decide(&c, 0.8, &steps) == YAW_FEEDBACK_CORRECT);
            assert(yaw_feedback_decide(&c, 0.7, &steps) == YAW_FEEDBACK_FAIL);
        } else if (!strcmp(name, "hunting")) {
            assert(yaw_feedback_decide(&c, 2, &steps) == YAW_FEEDBACK_CORRECT);
            assert(yaw_feedback_decide(&c, -1.5, &steps) == YAW_FEEDBACK_CORRECT);
            assert(yaw_feedback_decide(&c, 1, &steps) == YAW_FEEDBACK_FAIL && c.reversals == 2);
        } else if (!strcmp(name, "band")) {
            assert(yaw_feedback_decide(&c, 0.55, &steps) == YAW_FEEDBACK_RECHECK);
            assert(yaw_feedback_decide(&c, 0.55, &steps) == YAW_FEEDBACK_FAIL);
            assert(yaw_feedback_decide(&c, 0.5, &steps) == YAW_FEEDBACK_SUCCESS);
        } else if (!strcmp(name, "minimum")) {
            c.total_pulses = 43;
            assert(yaw_feedback_decide(&c, 0.8, &steps) == YAW_FEEDBACK_FAIL && steps == 0);
        } else return 2;
    }
    puts("OK");
    return 0;
}
