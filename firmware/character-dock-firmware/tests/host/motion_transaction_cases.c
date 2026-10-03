#include <assert.h>
#include <stdio.h>
#include <string.h>

#include "motion_transaction.h"

static uint64_t begin(motion_transaction_state_t *state, int32_t target)
{
    const uint64_t generation = motion_transaction_begin(state, target);
    assert(generation != 0);
    return generation;
}

static void complete(motion_transaction_state_t *state, uint64_t generation)
{
    assert(motion_transaction_mark_running(state, generation));
    assert(motion_transaction_claim_cleanup(state, generation));
    assert(motion_transaction_finish(state, generation, MOTION_TRANSACTION_COMPLETE));
}

static void stop_active(void)
{
    motion_transaction_state_t state;
    motion_transaction_init(&state);
    const uint64_t a = begin(&state, 400);
    assert(motion_transaction_mark_running(&state, a));
    assert(motion_transaction_request_stop(&state, a));
    assert(motion_transaction_stop_requested(&state, a));
    assert(motion_transaction_claim_cleanup(&state, a));
    assert(state.active_generation == a);
    assert(motion_transaction_finish(&state, a, MOTION_TRANSACTION_STOPPED));
    assert(state.phase == MOTION_TRANSACTION_IDLE);
    assert(state.active_generation == 0 && !state.position_valid);
    assert(state.current_steps == 0); // Never fabricate a partial position.
    assert(motion_transaction_begin(&state, 0) == 0);
}

static void late_stop_cleanup(void)
{
    motion_transaction_state_t state;
    motion_transaction_init(&state);
    const uint64_t a = begin(&state, 400);
    assert(motion_transaction_request_stop(&state, a));
    assert(motion_transaction_claim_cleanup(&state, a));
    // New work cannot own the executor while A still owns hardware cleanup.
    assert(motion_transaction_begin(&state, -400) == 0);
    assert(motion_transaction_finish(&state, a, MOTION_TRANSACTION_CANCELLED));
    const uint64_t b = begin(&state, -400);
    assert(b > a);
    assert(motion_transaction_mark_running(&state, b));
    assert(!motion_transaction_claim_cleanup(&state, a));
    assert(!motion_transaction_finish(&state, a, MOTION_TRANSACTION_STOPPED));
    assert(!motion_transaction_finish(&state, a, MOTION_TRANSACTION_FAULT));
    assert(state.active_generation == b && state.position_valid && !state.fault);
    assert(state.phase == MOTION_TRANSACTION_RUNNING && state.current_steps == 0);
}

static void late_completion(void)
{
    motion_transaction_state_t state;
    motion_transaction_init(&state);
    const uint64_t a = begin(&state, 400);
    complete(&state, a);
    const uint64_t b = begin(&state, 0);
    assert(!motion_transaction_claim_cleanup(&state, a));
    assert(!motion_transaction_finish(&state, a, MOTION_TRANSACTION_COMPLETE));
    assert(state.active_generation == b && state.current_steps == 400);
    complete(&state, b);
    assert(state.current_steps == 0);
}

static void stale_signal(void)
{
    motion_transaction_state_t state;
    motion_transaction_init(&state);
    const uint64_t a = begin(&state, 400);
    complete(&state, a);
    const uint64_t b = begin(&state, 0);
    assert(!motion_transaction_matches(&state, a));
    assert(!motion_transaction_request_stop(&state, a));
    assert(!motion_transaction_mark_running(&state, a));
    assert(!motion_transaction_stop_requested(&state, a));
    assert(!motion_transaction_claim_cleanup(&state, a));
    assert(!motion_transaction_stop_requested(&state, b));
    assert(motion_transaction_mark_running(&state, b));
    assert(state.active_generation == b);
}

static void idle_stop(void)
{
    motion_transaction_state_t state;
    motion_transaction_init(&state);
    const uint64_t idle = state.active_generation;
    const uint64_t b = begin(&state, 400);
    assert(!motion_transaction_request_stop(&state, idle));
    assert(!motion_transaction_stop_requested(&state, b));
    assert(motion_transaction_mark_running(&state, b));
}

static void stop_before_start(void)
{
    motion_transaction_state_t state;
    motion_transaction_init(&state);
    const uint64_t a = begin(&state, 400);
    assert(motion_transaction_request_stop(&state, a));
    assert(!motion_transaction_mark_running(&state, a));
    assert(motion_transaction_claim_cleanup(&state, a));
    assert(motion_transaction_finish(&state, a, MOTION_TRANSACTION_CANCELLED));
    assert(state.position_valid && state.current_steps == 0);
    assert(begin(&state, -400) > a);
}

static void completion_with_stop(void)
{
    motion_transaction_state_t state;
    motion_transaction_init(&state);
    const uint64_t a = begin(&state, 400);
    assert(motion_transaction_mark_running(&state, a));
    assert(motion_transaction_request_stop(&state, a));
    assert(motion_transaction_claim_cleanup(&state, a));
    // Only an executor-confirmed normal completion may commit the whole target.
    assert(motion_transaction_finish(&state, a, MOTION_TRANSACTION_COMPLETE));
    assert(state.position_valid && state.current_steps == 400);
    const uint64_t b = begin(&state, 0);
    assert(!motion_transaction_request_stop(&state, a));
    assert(motion_transaction_mark_running(&state, b));
}

static void cleanup_and_fault(void)
{
    motion_transaction_state_t state;
    motion_transaction_init(&state);
    const uint64_t a = begin(&state, 400);
    assert(!motion_transaction_finish(&state, a, MOTION_TRANSACTION_COMPLETE));
    assert(motion_transaction_claim_cleanup(&state, a));
    assert(!motion_transaction_claim_cleanup(&state, a));
    assert(!motion_transaction_mark_running(&state, a));
    assert(!motion_transaction_finish(&state, a, MOTION_TRANSACTION_COMPLETE));
    assert(motion_transaction_finish(&state, a, MOTION_TRANSACTION_FAULT));
    assert(state.fault && !state.position_valid && state.current_steps == 0);
    assert(motion_transaction_begin(&state, 0) == 0);
}

static void generation_exhaustion(void)
{
    motion_transaction_state_t state;
    motion_transaction_init(&state);
    state.last_generation = UINT64_MAX - 1;
    const uint64_t a = begin(&state, 400);
    assert(a == UINT64_MAX);
    complete(&state, a);
    assert(motion_transaction_begin(&state, 0) == 0);
    assert(state.phase == MOTION_TRANSACTION_IDLE && state.current_steps == 400);
}

int main(int argc, char **argv)
{
    assert(argc == 2);
    if (strcmp(argv[1], "stop_active") == 0) stop_active();
    else if (strcmp(argv[1], "late_stop_cleanup") == 0) late_stop_cleanup();
    else if (strcmp(argv[1], "late_completion") == 0) late_completion();
    else if (strcmp(argv[1], "stale_signal") == 0) stale_signal();
    else if (strcmp(argv[1], "idle_stop") == 0) idle_stop();
    else if (strcmp(argv[1], "stop_before_start") == 0) stop_before_start();
    else if (strcmp(argv[1], "completion_with_stop") == 0) completion_with_stop();
    else if (strcmp(argv[1], "cleanup_and_fault") == 0) cleanup_and_fault();
    else if (strcmp(argv[1], "generation_exhaustion") == 0) generation_exhaustion();
    else return 2;
    puts("OK");
    return 0;
}
