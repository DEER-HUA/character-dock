#include <assert.h>
#include <setjmp.h>
#include <stdio.h>
#include <string.h>

// Include the production worker to inspect ownership and inject exact interleavings.
#include "../../components/motion_controller/motion_controller.c"

struct stepper_executor { int unused; };
static struct stepper_executor executor;
static TaskFunction_t worker_entry;
static jmp_buf worker_idle;
static const char *scenario;
static uint32_t notifications;
static int critical_depth;
static int starts;
static int stops;
static bool enabled;
static bool injected_b;
static uint64_t a_generation;

static protocol_yaw_motion_t request(double target)
{
    protocol_yaw_motion_t motion = { .target_deg = target, .speed_dps = 18 };
    strcpy(motion.motion_id, "host_motion");
    return motion;
}

void host_enter(portMUX_TYPE *lock)
{
    assert(!critical_depth && !*lock);
    critical_depth = *lock = 1;
}

void host_exit(portMUX_TYPE *lock)
{
    assert(critical_depth == 1 && *lock == 1);
    critical_depth = *lock = 0;
}

void host_log(const char *tag, const char *format, ...)
{
    (void)tag; (void)format;
    assert(!critical_depth);
}

BaseType_t xTaskCreatePinnedToCore(TaskFunction_t entry, const char *name, uint32_t stack,
                                  void *arg, unsigned int priority, TaskHandle_t *out, int core)
{
    (void)name; (void)stack; (void)arg; (void)priority; (void)core;
    worker_entry = entry;
    *out = &executor;
    return pdPASS;
}

BaseType_t xTaskNotifyGive(TaskHandle_t task)
{
    assert(task && !critical_depth);
    ++notifications;
    return pdPASS;
}

uint32_t ulTaskNotifyTake(BaseType_t clear, TickType_t ticks)
{
    assert(clear == pdTRUE && ticks == portMAX_DELAY && !critical_depth);
    if (!injected_b && !s_transaction.active_generation &&
        (strcmp(scenario, "old_wakeup") == 0 || strcmp(scenario, "late_cleanup") == 0 ||
         strcmp(scenario, "pending_stop") == 0)) {
        injected_b = true;
        protocol_yaw_motion_t b = request(strcmp(scenario, "pending_stop") == 0 ? -45 : 0);
        assert(motion_controller_request_yaw(&b, NULL));
        assert(s_transaction.active_generation > a_generation);
        if (strcmp(scenario, "late_cleanup") == 0) {
            const uint64_t b_generation = s_transaction.active_generation;
            const int previous_stops = stops;
            yaw_stop(a_generation, false);
            yaw_fault(a_generation, ESP_ERR_INVALID_STATE);
            yaw_cleanup_fault(a_generation, ESP_ERR_INVALID_STATE);
            assert(!yaw_finish(a_generation, MOTION_TRANSACTION_COMPLETE));
            assert(s_transaction.active_generation == b_generation);
            assert(stops == previous_stops && enabled);
            assert(!s_transaction.fault && s_transaction.position_valid);
        }
    }
    if (!notifications) {
        assert(s_transaction.active_generation == 0);
        longjmp(worker_idle, 1); // Simulate the idle task blocking, with no sleeps.
    }
    const uint32_t count = notifications;
    notifications = 0;
    return count;
}

esp_err_t stepper_executor_init(const stepper_executor_config_t *config, stepper_executor_t **out)
{
    assert(config->max_pulses == 6400 && !critical_depth);
    *out = &executor;
    return ESP_OK;
}

esp_err_t stepper_executor_enable(stepper_executor_t *axis, bool enable)
{
    assert(axis == &executor && !critical_depth);
    enabled = enable;
    return ESP_OK;
}

esp_err_t stepper_executor_start(stepper_executor_t *axis, int dir,
                                const uint32_t *periods, size_t pulses)
{
    assert(axis == &executor && !critical_depth && enabled);
    assert(s_transaction.phase == MOTION_TRANSACTION_RUNNING && pulses == 400);
    assert(dir == (s_delta_steps > 0 ? 0 : 1));
    for (size_t i = 0; i < pulses; ++i) assert(periods[i] == 6250);
    ++starts;
    return ESP_OK;
}

esp_err_t stepper_executor_wait(stepper_executor_t *axis, TickType_t ticks)
{
    assert(axis == &executor && !critical_depth);
    if (!ticks) return ESP_ERR_TIMEOUT;
    if (strcmp(scenario, "cleanup_busy") == 0) {
        assert(motion_controller_request_stop(NULL));
        return ESP_ERR_TIMEOUT;
    }
    if (starts == 1 && strcmp(scenario, "old_wakeup") == 0) {
        // Stop is captured for A while A's confirmed completion is returning.
        assert(motion_controller_request_stop(NULL));
    }
    return ESP_OK;
}

esp_err_t stepper_executor_stop(stepper_executor_t *axis)
{
    assert(axis == &executor && !critical_depth);
    assert(s_transaction.active_generation == a_generation);
    assert(s_transaction.phase == MOTION_TRANSACTION_CLEANUP);
    ++stops;
    protocol_yaw_motion_t b = request(-45);
    assert(!motion_controller_request_yaw(&b, NULL));
    assert(s_transaction.active_generation == a_generation);
    return ESP_OK;
}

int main(int argc, char **argv)
{
    assert(argc == 2);
    scenario = argv[1];
    const stepper_executor_config_t config = { .max_pulses = 6400 };
    assert(motion_controller_init(&config) == ESP_OK);
    if (strcmp(scenario, "idle_stop") == 0) assert(motion_controller_request_stop(NULL));
    protocol_yaw_motion_t a = request(45);
    assert(motion_controller_request_yaw(&a, NULL));
    a_generation = s_transaction.active_generation;
    if (strcmp(scenario, "pending_stop") == 0) assert(motion_controller_request_stop(NULL));
    if (setjmp(worker_idle) == 0) worker_entry(NULL);
    assert(!critical_depth && s_transaction.active_generation == 0);
    if (strcmp(scenario, "cleanup_busy") == 0) {
        assert(starts == 1 && stops == 1 && enabled);
        assert(!s_transaction.position_valid && s_transaction.current_steps == 0);
        assert(!motion_controller_request_yaw(&a, NULL));
    } else if (strcmp(scenario, "pending_stop") == 0) {
        assert(starts == 1 && stops == 1 && enabled);
        assert(s_transaction.position_valid && s_transaction.current_steps == -400);
    } else if (strcmp(scenario, "idle_stop") == 0) {
        assert(starts == 1 && stops == 0 && enabled);
        assert(s_transaction.position_valid && s_transaction.current_steps == 400);
    } else {
        assert(starts == 2 && stops == 0 && enabled);
        assert(s_transaction.position_valid && s_transaction.current_steps == 0);
    }
    puts("OK");
    return 0;
}
