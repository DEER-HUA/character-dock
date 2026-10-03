#include "motion_transaction.h"

void motion_transaction_init(motion_transaction_state_t *state)
{
    *state = (motion_transaction_state_t) { .position_valid = true };
}

bool motion_transaction_matches(const motion_transaction_state_t *state, uint64_t generation)
{
    return generation != 0 && state->active_generation == generation;
}

uint64_t motion_transaction_begin(motion_transaction_state_t *state, int32_t target_steps)
{
    if (state->phase != MOTION_TRANSACTION_IDLE || !state->position_valid ||
        state->fault || state->last_generation == UINT64_MAX) {
        return 0;
    }
    state->active_generation = ++state->last_generation;
    state->stop_generation = 0;
    state->target_steps = target_steps;
    state->output_started = false;
    state->phase = MOTION_TRANSACTION_PENDING;
    return state->active_generation;
}

bool motion_transaction_request_stop(motion_transaction_state_t *state, uint64_t generation)
{
    if (!motion_transaction_matches(state, generation)) return false;
    state->stop_generation = generation;
    return true;
}

bool motion_transaction_stop_requested(const motion_transaction_state_t *state, uint64_t generation)
{
    return motion_transaction_matches(state, generation) && state->stop_generation == generation;
}

bool motion_transaction_mark_running(motion_transaction_state_t *state, uint64_t generation)
{
    if (!motion_transaction_matches(state, generation) ||
        state->phase != MOTION_TRANSACTION_PENDING ||
        motion_transaction_stop_requested(state, generation)) return false;
    state->phase = MOTION_TRANSACTION_RUNNING;
    state->output_started = true;
    return true;
}

bool motion_transaction_claim_cleanup(motion_transaction_state_t *state, uint64_t generation)
{
    if (!motion_transaction_matches(state, generation) ||
        state->phase == MOTION_TRANSACTION_CLEANUP) return false;
    // Keep ownership until executor cleanup has finished, not merely until stop is requested.
    state->phase = MOTION_TRANSACTION_CLEANUP;
    return true;
}

bool motion_transaction_finish(motion_transaction_state_t *state, uint64_t generation,
                               motion_transaction_result_t result)
{
    if (!motion_transaction_matches(state, generation) ||
        state->phase != MOTION_TRANSACTION_CLEANUP) return false;
    if (result == MOTION_TRANSACTION_COMPLETE) {
        if (!state->output_started) return false;
        state->current_steps = state->target_steps;
    } else if (result == MOTION_TRANSACTION_CANCELLED) {
        if (state->output_started) return false;
    } else if (result == MOTION_TRANSACTION_STOPPED || result == MOTION_TRANSACTION_FAULT) {
        state->position_valid = false;
        if (result == MOTION_TRANSACTION_FAULT) state->fault = true;
    } else {
        return false;
    }
    state->active_generation = 0;
    state->stop_generation = 0;
    state->phase = MOTION_TRANSACTION_IDLE;
    return true;
}
