// A deterministic sensor producer only; decisions remain in production yaw_feedback.
// The including executor shim advances host_motor_steps only on complete reap.
static int64_t host_motor_steps;
static int32_t host_pending_steps;
bool yaw_observer_get_snapshot(yaw_observer_snapshot_t *out)
{
    const int64_t sample_time = (HOST_TIME_US / 50000) * 50000;
    *out = (yaw_observer_snapshot_t) {
        .initialized = true, .available = true, .sample_valid = true, .continuity_valid = true,
        .health = YAW_OBSERVER_READY, .md = true,
        .sample_counter = (uint64_t)(sample_time / 50000) + 1, .sample_time_us = sample_time,
        .canonical_yaw_counts = 1000 + (int64_t)round(host_motor_steps * (4096.0 / 3200.0)),
        .agc = 65, .magnitude = 2100,
    };
    return true;
}
esp_err_t stepper_executor_start_burst(stepper_executor_t *axis, int dir,
    const uint32_t *periods, size_t pulses, uint32_t *ticket)
{
    const esp_err_t err = stepper_executor_start(axis, dir, periods, pulses);
    *ticket = (uint32_t)starts;
    if (err == ESP_OK) host_pending_steps = dir ? -(int32_t)pulses : (int32_t)pulses;
    return err;
}
esp_err_t stepper_executor_wait_burst(stepper_executor_t *axis, uint32_t ticket, TickType_t ticks)
{
    assert(ticket == (uint32_t)starts);
    const esp_err_t err = stepper_executor_wait(axis, ticks);
    if (err == ESP_OK) { host_motor_steps += host_pending_steps; host_pending_steps = 0; }
    return err;
}
