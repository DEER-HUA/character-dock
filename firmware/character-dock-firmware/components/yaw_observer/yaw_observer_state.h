#ifndef CHARACTER_DOCK_YAW_OBSERVER_STATE_H
#define CHARACTER_DOCK_YAW_OBSERVER_STATE_H

#include "yaw_observer.h"

// At 20 Hz, a larger gap cannot be trusted as consecutive samples.
#define YAW_OBSERVER_MAX_GAP_US 200000

typedef struct {
    yaw_observer_snapshot_t snapshot;
    bool reference_established;
    bool previous_valid;
    uint16_t previous_raw;
    int64_t accumulated_raw_counts;
} yaw_observer_state_t;

int yaw_observer_raw_delta(uint16_t previous_raw, uint16_t current_raw);
void yaw_observer_state_init(yaw_observer_state_t *state);
void yaw_observer_state_update(yaw_observer_state_t *state, bool read_ok,
                               const yaw_observer_reading_t *reading, int64_t now_us);

#endif
