#include "motion_transaction.h"

void motion_transaction_init(motion_transaction_state_t *state)
{
    *state = (motion_transaction_state_t) { .reference = MOTION_REFERENCE_UNREFERENCED };
}

bool motion_transaction_matches(const motion_transaction_state_t *state, uint64_t generation)
{
    return generation != 0 && state->active_generation == generation;
}

uint64_t motion_transaction_begin(motion_transaction_state_t *state, int32_t target_steps)
{
    const bool may_reference = state->reference == MOTION_REFERENCE_UNREFERENCED;
    if (state->phase != MOTION_TRANSACTION_IDLE ||
        (!may_reference && (state->reference != MOTION_REFERENCE_REFERENCED || !state->position_valid)) ||
        state->fault || state->last_generation == UINT64_MAX) {
        return 0;
    }
    state->active_generation = ++state->last_generation;
    state->stop_generation = 0;
    state->target_steps = target_steps;
    state->output_started = false;
    state->arming_started = false;
    state->acknowledged = false;
    state->timeout_committed = false;
    state->stop_replies_pending = 0;
    state->phase = MOTION_TRANSACTION_PENDING;
    return state->active_generation;
}

bool motion_transaction_acknowledge(motion_transaction_state_t *state, uint64_t generation)
{
    if (!motion_transaction_matches(state, generation) || state->acknowledged ||
        state->phase != MOTION_TRANSACTION_PENDING) return false;
    state->acknowledged = true;
    return true;
}

bool motion_transaction_abandon(motion_transaction_state_t *state, uint64_t generation)
{
    if (!motion_transaction_matches(state, generation) || state->acknowledged ||
        state->phase != MOTION_TRANSACTION_PENDING) return false;
    state->active_generation = state->stop_generation = 0;
    state->stop_replies_pending = 0;
    state->phase = MOTION_TRANSACTION_IDLE;
    return true;
}

bool motion_transaction_request_stop(motion_transaction_state_t *state, uint64_t generation)
{
    if (!motion_transaction_matches(state, generation) ||
        state->phase == MOTION_TRANSACTION_CLEANUP) return false;
    state->stop_generation = generation;
    ++state->stop_replies_pending;
    return true;
}

bool motion_transaction_stop_replied(motion_transaction_state_t *state, uint64_t generation)
{
    if (!motion_transaction_matches(state, generation) || !state->stop_replies_pending) return false;
    --state->stop_replies_pending;
    return true;
}

bool motion_transaction_claim_completion(motion_transaction_state_t *state, uint64_t generation)
{
    if (state->reference != MOTION_REFERENCE_REFERENCED || !state->position_valid ||
        motion_transaction_stop_requested(state, generation) ||
        (!state->output_started && state->target_steps != state->current_steps)) return false;
    return motion_transaction_claim_cleanup(state, generation);
}

bool motion_transaction_stop_requested(const motion_transaction_state_t *state, uint64_t generation)
{
    return motion_transaction_matches(state, generation) && state->stop_generation == generation;
}

bool motion_transaction_mark_arming(motion_transaction_state_t *state, uint64_t generation)
{
    if (!motion_transaction_matches(state, generation) ||
        state->phase != MOTION_TRANSACTION_PENDING || !state->acknowledged ||
        state->reference != MOTION_REFERENCE_UNREFERENCED ||
        motion_transaction_stop_requested(state, generation)) return false;
    state->phase = MOTION_TRANSACTION_RUNNING;
    state->arming_started = true;
    return true;
}

bool motion_transaction_commit_reference(motion_transaction_state_t *state, uint64_t generation)
{
    if (!motion_transaction_matches(state, generation) ||
        state->phase != MOTION_TRANSACTION_RUNNING || !state->arming_started ||
        state->reference != MOTION_REFERENCE_UNREFERENCED ||
        motion_transaction_stop_requested(state, generation)) return false;
    // Open-loop convention after enable settle, conditional on external VM power.
    state->current_steps = 0;
    state->reference = MOTION_REFERENCE_REFERENCED;
    state->position_valid = true;
    return true;
}

bool motion_transaction_mark_running(motion_transaction_state_t *state, uint64_t generation)
{
    if (!motion_transaction_matches(state, generation) ||
        (state->phase != MOTION_TRANSACTION_PENDING && state->phase != MOTION_TRANSACTION_RUNNING) ||
        !state->acknowledged || state->output_started ||
        state->reference != MOTION_REFERENCE_REFERENCED || !state->position_valid ||
        motion_transaction_stop_requested(state, generation)) return false;
    state->phase = MOTION_TRANSACTION_RUNNING;
    state->output_started = true; // STEP-start authorization, before any executor side effects.
    return true;
}

bool motion_transaction_claim_cleanup(motion_transaction_state_t *state, uint64_t generation)
{
    if (!motion_transaction_matches(state, generation) ||
        state->phase == MOTION_TRANSACTION_CLEANUP || !state->acknowledged ||
        state->stop_replies_pending != 0) return false;
    // Keep ownership until executor cleanup has finished, not merely until stop is requested.
    state->phase = MOTION_TRANSACTION_CLEANUP;
    return true;
}

motion_transaction_timeout_claim_t motion_transaction_claim_timeout(motion_transaction_state_t *state,
                                                                   uint64_t generation)
{
    if (!motion_transaction_matches(state, generation) || !state->acknowledged ||
        (state->phase != MOTION_TRANSACTION_PENDING && state->phase != MOTION_TRANSACTION_RUNNING)) {
        return MOTION_TRANSACTION_TIMEOUT_UNAVAILABLE;
    }
    if (motion_transaction_stop_requested(state, generation)) return MOTION_TRANSACTION_TIMEOUT_STOP_WON;
    if (!motion_transaction_claim_cleanup(state, generation)) return MOTION_TRANSACTION_TIMEOUT_UNAVAILABLE;
    // Caller holds the same lock as Stop bind: CLEANUP and timeout cause commit together.
    state->timeout_committed = true;
    return MOTION_TRANSACTION_TIMEOUT_CLAIMED;
}

bool motion_transaction_finish(motion_transaction_state_t *state, uint64_t generation,
                               motion_transaction_result_t result)
{
    if (!motion_transaction_matches(state, generation) ||
        state->phase != MOTION_TRANSACTION_CLEANUP) return false;
    if (state->timeout_committed && result != MOTION_TRANSACTION_FAULT) return false;
    if (result == MOTION_TRANSACTION_COMPLETE) {
        if (state->reference != MOTION_REFERENCE_REFERENCED || !state->position_valid ||
            state->stop_generation != 0 ||
            (!state->output_started && state->target_steps != state->current_steps)) return false;
        state->current_steps = state->target_steps;
    } else if (result == MOTION_TRANSACTION_CANCELLED) {
        if (state->output_started) return false;
        if (state->reference != MOTION_REFERENCE_REFERENCED) {
            state->reference = MOTION_REFERENCE_UNKNOWN_LOCKED;
            state->position_valid = false;
        }
    } else if (result == MOTION_TRANSACTION_STOPPED || result == MOTION_TRANSACTION_FAULT) {
        state->position_valid = false;
        state->reference = result == MOTION_TRANSACTION_FAULT ? MOTION_REFERENCE_FAULT :
                                                               MOTION_REFERENCE_UNKNOWN_LOCKED;
        if (result == MOTION_TRANSACTION_FAULT) state->fault = true;
    } else {
        return false;
    }
    state->active_generation = 0;
    state->stop_generation = 0;
    state->acknowledged = false;
    state->timeout_committed = false;
    state->stop_replies_pending = 0;
    state->phase = MOTION_TRANSACTION_IDLE;
    return true;
}
