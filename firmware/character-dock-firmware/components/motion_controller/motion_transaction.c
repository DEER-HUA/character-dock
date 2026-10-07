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
    state->endpoint_verified = false;
    state->burst_active = false;
    state->burst_sequence = 0;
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
        !state->feedback_reference_ready || !state->endpoint_verified || state->burst_active ||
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
    state->actuator_step_ledger = 0;
    state->reference = MOTION_REFERENCE_REFERENCED;
    state->position_valid = true;
    return true;
}

bool motion_transaction_mark_running(motion_transaction_state_t *state, uint64_t generation)
{
    if (state->output_started) return false;
    return motion_transaction_authorize_burst(state, generation, state->target_steps - state->current_steps) != 0;
}

bool motion_transaction_commit_feedback_reference(motion_transaction_state_t *state, uint64_t generation)
{
    if (!motion_transaction_matches(state, generation) || !state->acknowledged ||
        state->phase == MOTION_TRANSACTION_CLEANUP || state->output_started ||
        state->reference != MOTION_REFERENCE_REFERENCED || state->feedback_reference_ready ||
        motion_transaction_stop_requested(state, generation)) return false;
    state->feedback_reference_ready = true;
    return true;
}

uint32_t motion_transaction_authorize_burst(motion_transaction_state_t *state, uint64_t generation, int32_t steps)
{
    if (!motion_transaction_matches(state, generation) ||
        (state->phase != MOTION_TRANSACTION_PENDING && state->phase != MOTION_TRANSACTION_RUNNING) ||
        !state->acknowledged || state->burst_active || state->burst_sequence == UINT32_MAX ||
        !state->feedback_reference_ready || state->reference != MOTION_REFERENCE_REFERENCED ||
        !state->position_valid || !steps || motion_transaction_stop_requested(state, generation)) return 0;
    state->phase = MOTION_TRANSACTION_RUNNING;
    state->output_started = true; // Transaction-sticky, even between fully reaped bursts.
    state->endpoint_verified = false;
    state->burst_active = true;
    state->burst_steps = steps;
    return ++state->burst_sequence;
}

bool motion_transaction_reap_burst(motion_transaction_state_t *state, uint64_t generation, uint32_t burst)
{
    if (!motion_transaction_matches(state, generation) || state->phase != MOTION_TRANSACTION_RUNNING ||
        !state->burst_active || burst != state->burst_sequence) return false;
    state->actuator_step_ledger += state->burst_steps;
    state->burst_active = false;
    return true;
}

bool motion_transaction_verify_endpoint(motion_transaction_state_t *state, uint64_t generation)
{
    if (!motion_transaction_matches(state, generation) || !state->acknowledged ||
        state->phase == MOTION_TRANSACTION_CLEANUP || state->burst_active ||
        !state->feedback_reference_ready || state->reference != MOTION_REFERENCE_REFERENCED ||
        motion_transaction_stop_requested(state, generation)) return false;
    state->endpoint_verified = true;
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
            !state->feedback_reference_ready || !state->endpoint_verified || state->burst_active ||
            state->stop_generation != 0 ||
            (!state->output_started && state->target_steps != state->current_steps)) return false;
        state->current_steps = state->target_steps;
    } else if (result == MOTION_TRANSACTION_CANCELLED) {
        if (state->output_started) return false;
        if (state->reference != MOTION_REFERENCE_REFERENCED || !state->feedback_reference_ready) {
            state->reference = MOTION_REFERENCE_UNKNOWN_LOCKED;
            state->position_valid = false;
        }
    } else if (result == MOTION_TRANSACTION_STOPPED || result == MOTION_TRANSACTION_FAULT ||
               result == MOTION_TRANSACTION_FEEDBACK_FAILED) {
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
