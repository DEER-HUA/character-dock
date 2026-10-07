#pragma once

#include <stdbool.h>
#include <stdint.h>

typedef enum {
    MOTION_TRANSACTION_IDLE,
    MOTION_TRANSACTION_PENDING,
    MOTION_TRANSACTION_RUNNING,
    MOTION_TRANSACTION_CLEANUP,
} motion_transaction_phase_t;

typedef enum {
    MOTION_REFERENCE_UNREFERENCED,
    MOTION_REFERENCE_REFERENCED,
    MOTION_REFERENCE_UNKNOWN_LOCKED,
    MOTION_REFERENCE_FAULT,
} motion_reference_state_t;

typedef enum {
    MOTION_TRANSACTION_COMPLETE,
    MOTION_TRANSACTION_CANCELLED,
    MOTION_TRANSACTION_STOPPED,
    MOTION_TRANSACTION_FEEDBACK_FAILED,
    MOTION_TRANSACTION_FAULT,
} motion_transaction_result_t;

typedef enum {
    MOTION_TRANSACTION_TIMEOUT_UNAVAILABLE,
    MOTION_TRANSACTION_TIMEOUT_STOP_WON,
    MOTION_TRANSACTION_TIMEOUT_CLAIMED,
} motion_transaction_timeout_claim_t;

// Pure state transitions. The controller must serialize every access with its lock.
typedef struct {
    uint64_t last_generation;
    uint64_t active_generation;
    uint64_t stop_generation;
    motion_transaction_phase_t phase;
    motion_reference_state_t reference;
    int32_t current_steps;
    int32_t target_steps;
    bool output_started;
    bool arming_started;
    bool acknowledged;
    bool timeout_committed;
    unsigned int stop_replies_pending;
    bool position_valid;
    bool fault;
    bool feedback_reference_ready;
    bool endpoint_verified;
    uint32_t burst_sequence;
    bool burst_active;
    int32_t burst_steps;
    int64_t actuator_step_ledger; // Completed signed output only; never physical angle truth.
} motion_transaction_state_t;

void motion_transaction_init(motion_transaction_state_t *state);
uint64_t motion_transaction_begin(motion_transaction_state_t *state, int32_t target_steps);
bool motion_transaction_acknowledge(motion_transaction_state_t *state, uint64_t generation);
bool motion_transaction_abandon(motion_transaction_state_t *state, uint64_t generation);
bool motion_transaction_matches(const motion_transaction_state_t *state, uint64_t generation);
bool motion_transaction_request_stop(motion_transaction_state_t *state, uint64_t generation);
bool motion_transaction_stop_requested(const motion_transaction_state_t *state, uint64_t generation);
bool motion_transaction_stop_replied(motion_transaction_state_t *state, uint64_t generation);
bool motion_transaction_claim_completion(motion_transaction_state_t *state, uint64_t generation);
bool motion_transaction_mark_arming(motion_transaction_state_t *state, uint64_t generation);
bool motion_transaction_commit_reference(motion_transaction_state_t *state, uint64_t generation);
bool motion_transaction_mark_running(motion_transaction_state_t *state, uint64_t generation);
bool motion_transaction_commit_feedback_reference(motion_transaction_state_t *state, uint64_t generation);
uint32_t motion_transaction_authorize_burst(motion_transaction_state_t *state, uint64_t generation, int32_t steps);
bool motion_transaction_reap_burst(motion_transaction_state_t *state, uint64_t generation, uint32_t burst);
bool motion_transaction_verify_endpoint(motion_transaction_state_t *state, uint64_t generation);
bool motion_transaction_claim_cleanup(motion_transaction_state_t *state, uint64_t generation);
motion_transaction_timeout_claim_t motion_transaction_claim_timeout(motion_transaction_state_t *state,
                                                                   uint64_t generation);
bool motion_transaction_finish(motion_transaction_state_t *state, uint64_t generation,
                               motion_transaction_result_t result);
