#ifndef CHARACTER_DOCK_YAW_OBSERVER_H
#define CHARACTER_DOCK_YAW_OBSERVER_H

#include <stdbool.h>
#include <stdint.h>

typedef enum {
    YAW_OBSERVER_STARTING,
    YAW_OBSERVER_INIT_FAILED,
    YAW_OBSERVER_READ_ERROR,
    YAW_OBSERVER_MAGNET_INVALID,
    YAW_OBSERVER_READY,
} yaw_observer_health_t;

typedef struct {
    uint16_t raw;
    uint8_t status;
    uint8_t agc;
    uint16_t magnitude;
} yaw_observer_reading_t;

typedef struct {
    bool initialized; // I2C bus and device handle initialized, not a motion flag.
    bool available;   // Most recent I2C sample succeeded, regardless of magnet health.
    bool sample_valid;
    bool continuity_valid; // Sticky false after a gap; missing motion is not reconstructed.
    yaw_observer_health_t health;
    uint16_t raw;      // Latest complete I2C reading; retained on a read error.
    uint8_t status;
    bool md;
    bool ml;
    bool mh;
    uint8_t agc;
    uint16_t magnitude;
    double canonical_yaw_deg; // Observer-only reference, never the controller's zero.
    int64_t canonical_yaw_counts; // Same existing accumulation, positive yaw sign, no new reference.
    uint64_t sample_counter;  // Number of good angle samples.
    int64_t sample_time_us;   // Monotonic timestamp of the last good sample.
    int64_t attempt_time_us;
    yaw_observer_reading_t last_good;
} yaw_observer_snapshot_t;

// Call once after motor safety and the serialized runtime log sink are initialized.
// Initialization and reads run in a separate low-priority task; failures are optional.
void yaw_observer_init(void);

// Copies cached state only. Never performs I2C or updates motion/position validity.
bool yaw_observer_get_snapshot(yaw_observer_snapshot_t *out);

#endif
