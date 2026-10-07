#include "yaw_observer_state.h"

#include <string.h>

int yaw_observer_raw_delta(uint16_t previous_raw, uint16_t current_raw)
{
    int delta = (int)(current_raw & 0x0FFFU) - (int)(previous_raw & 0x0FFFU);
    if (delta >= 2048) delta -= 4096;
    if (delta < -2048) delta += 4096;
    return delta;
}

void yaw_observer_state_init(yaw_observer_state_t *state)
{
    memset(state, 0, sizeof(*state));
    state->snapshot.health = YAW_OBSERVER_STARTING;
}

static void lose_continuity(yaw_observer_state_t *state)
{
    state->previous_valid = false;
    state->snapshot.continuity_valid = false;
}

void yaw_observer_state_update(yaw_observer_state_t *state, bool read_ok,
                               const yaw_observer_reading_t *reading, int64_t now_us)
{
    yaw_observer_snapshot_t *snapshot = &state->snapshot;
    snapshot->attempt_time_us = now_us;
    snapshot->available = read_ok && reading != NULL;
    snapshot->sample_valid = false;
    if (!snapshot->available) {
        snapshot->health = YAW_OBSERVER_READ_ERROR;
        lose_continuity(state);
        return;
    }

    snapshot->raw = reading->raw & 0x0FFFU;
    snapshot->status = reading->status;
    snapshot->md = (reading->status & 0x20U) != 0;
    snapshot->ml = (reading->status & 0x10U) != 0;
    snapshot->mh = (reading->status & 0x08U) != 0;
    snapshot->agc = reading->agc;
    snapshot->magnitude = reading->magnitude & 0x0FFFU;
    if (!snapshot->md || snapshot->ml || snapshot->mh) {
        snapshot->health = YAW_OBSERVER_MAGNET_INVALID;
        lose_continuity(state);
        return;
    }

    if (!state->reference_established) {
        // A diagnostic reference only; no relationship to controller/homing zero.
        state->reference_established = true;
        snapshot->continuity_valid = true;
    } else if (state->previous_valid) {
        if (now_us < snapshot->sample_time_us ||
            now_us - snapshot->sample_time_us > YAW_OBSERVER_MAX_GAP_US) {
            lose_continuity(state);
        } else {
            state->accumulated_raw_counts +=
                yaw_observer_raw_delta(state->previous_raw, snapshot->raw);
        }
    }
    // First/recovered sample anchors RAW without inventing motion across a gap.
    state->previous_raw = snapshot->raw;
    state->previous_valid = true;
    snapshot->canonical_yaw_deg = -state->accumulated_raw_counts * (360.0 / 4096.0);
    snapshot->canonical_yaw_counts = -state->accumulated_raw_counts;
    snapshot->last_good = (yaw_observer_reading_t) {
        .raw = snapshot->raw, .status = snapshot->status,
        .agc = snapshot->agc, .magnitude = snapshot->magnitude,
    };
    ++snapshot->sample_counter;
    snapshot->sample_time_us = now_us;
    snapshot->sample_valid = true;
    snapshot->health = YAW_OBSERVER_READY;
}
