#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <string.h>
#include "../../components/stepper_executor/stepper_executor.c"

static int levels[48], last_en_write, transmits, disable_calls;
static bool fail_disable, fail_en, fail_step_cleanup, expect_isolation, step_owned_by_rmt;
static rmt_tx_event_callbacks_t callbacks;
static void *callback_context;
static uint32_t expected_periods[800];
static size_t expected_pulses;

esp_err_t gpio_set_level(gpio_num_t pin, uint32_t level)
{
    if (pin == 4 && fail_step_cleanup) return ESP_ERR_INVALID_STATE;
    if (pin == 6) {
        last_en_write = (int)level;
        if (fail_en && level) return ESP_ERR_INVALID_STATE;
    }
    levels[pin] = (int)level; return ESP_OK;
}
esp_err_t gpio_set_direction(gpio_num_t pin, int mode)
{
    assert(mode == GPIO_MODE_OUTPUT);
    if (pin == 4 && fail_step_cleanup) return ESP_ERR_INVALID_STATE;
    if (pin == 4) step_owned_by_rmt = false;
    return ESP_OK;
}
esp_err_t gpio_config(const gpio_config_t *config) { (void)config; return ESP_OK; }
void vTaskDelay(TickType_t ticks) { assert(ticks > 0); }
SemaphoreHandle_t xSemaphoreCreateBinary(void) { return calloc(1, sizeof(int)); }
BaseType_t xSemaphoreTake(SemaphoreHandle_t semaphore, TickType_t ticks)
{ (void)ticks; if (!*(int *)semaphore) return pdFALSE; *(int *)semaphore = 0; return pdTRUE; }
BaseType_t xSemaphoreGiveFromISR(SemaphoreHandle_t semaphore, BaseType_t *woken)
{ *(int *)semaphore = 1; *woken = pdFALSE; return pdTRUE; }
void vSemaphoreDelete(SemaphoreHandle_t semaphore) { free(semaphore); }
esp_err_t rmt_new_tx_channel(const rmt_tx_channel_config_t *config, rmt_channel_handle_t *out)
{
    assert(config->mem_block_symbols == 48 && !config->flags.with_dma && config->trans_queue_depth == 1);
    *out = &disable_calls; step_owned_by_rmt = true; return ESP_OK;
}
esp_err_t rmt_new_copy_encoder(const rmt_copy_encoder_config_t *config, rmt_encoder_handle_t *out)
{ (void)config; *out = &transmits; return ESP_OK; }
esp_err_t rmt_tx_register_event_callbacks(rmt_channel_handle_t channel, const rmt_tx_event_callbacks_t *cb, void *context)
{ (void)channel; callbacks = *cb; callback_context = context; return ESP_OK; }
esp_err_t rmt_del_encoder(rmt_encoder_handle_t encoder) { (void)encoder; return ESP_OK; }
esp_err_t rmt_del_channel(rmt_channel_handle_t channel) { (void)channel; return ESP_OK; }
esp_err_t rmt_tx_switch_gpio(rmt_channel_handle_t channel, int pin, bool invert)
{ (void)channel; assert(pin == 4 && !invert); step_owned_by_rmt = true; return ESP_OK; }
esp_err_t rmt_enable(rmt_channel_handle_t channel) { (void)channel; return ESP_OK; }
esp_err_t rmt_disable(rmt_channel_handle_t channel)
{
    (void)channel; ++disable_calls;
    if (expect_isolation) assert(last_en_write == 1);
    return fail_disable ? ESP_ERR_INVALID_STATE : ESP_OK;
}
esp_err_t rmt_encoder_reset(rmt_encoder_handle_t encoder) { (void)encoder; return ESP_OK; }
esp_err_t rmt_transmit(rmt_channel_handle_t channel, rmt_encoder_handle_t encoder,
                       const void *data, size_t length, const rmt_transmit_config_t *config)
{
    (void)channel; (void)encoder; ++transmits;
    assert(length == expected_pulses * sizeof(rmt_symbol_word_t));
    assert(config->flags.eot_level == 0 && !config->loop_count && config->flags.queue_nonblocking);
    const rmt_symbol_word_t *symbols = data;
    for (size_t i = 0; i < expected_pulses; ++i) {
        assert(symbols[i].level0 == 1 && symbols[i].duration0 == 10 && symbols[i].level1 == 0);
        assert(symbols[i].duration1 == expected_periods[i] - 10);
    }
    return ESP_OK;
}

int main(int argc, char **argv)
{
    assert(argc == 2);
    const char *test = argv[1];
    double peak = 160;
    size_t pulses = 400;
    bool representable = true;
    if (!strcmp(test, "min_rate")) peak = 1000000.0 / 32777.0;
    if (!strcmp(test, "low_inside")) peak = 1000000.0 / 32777.4999;
    if (!strcmp(test, "low_outside")) { peak = 1000000.0 / 32777.5001; representable = false; }
    if (!strcmp(test, "high_inside")) { peak = 1000000.0 / 10.5001; pulses = 1; }
    if (!strcmp(test, "high_outside")) { peak = 1000000.0 / 10.4999; pulses = 1; representable = false; }
    if (!strcmp(test, "ramp")) { peak = 500; pulses = 800; }
    if (!strcmp(test, "zero")) { peak = 1e-300; pulses = 0; }
    uint64_t waveform = 0;
    const esp_err_t built = stepper_executor_build_profile(pulses, peak, 160, 200,
        expected_periods, 800, &waveform);
    assert((built == ESP_OK) == representable);
    if (!representable) {
        const stepper_executor_config_t config = { .step_gpio = 4, .dir_gpio = 5, .en_gpio = 6, .max_pulses = 800 };
        stepper_executor_t *axis = NULL;
        assert(stepper_executor_init(&config, &axis) == ESP_OK);
        assert(stepper_executor_validate_profile(expected_periods, pulses) == ESP_ERR_INVALID_ARG);
        assert(stepper_executor_start(axis, 0, expected_periods, pulses) == ESP_ERR_INVALID_ARG);
        assert(!transmits && levels[6] == 1);
        puts("OK"); return 0;
    }
    assert(stepper_executor_validate_profile(expected_periods, pulses) == ESP_OK);
    uint64_t sum = 0;
    for (size_t i = 0; i < pulses; ++i) sum += expected_periods[i];
    assert(sum == waveform);
    if (!strcmp(test, "baseline")) {
        assert(waveform == 2500000);
        for (size_t i = 0; i < pulses; ++i) assert(expected_periods[i] == 6250);
    }
    if (!strcmp(test, "ramp")) {
        for (size_t i = 0; i < pulses; ++i) {
            const size_t index = i < 200 ? i : pulses - 1 - i;
            const double pps = (i < 200 || i >= 600) ? 160 + 340.0 * index / 199.0 : 500;
            assert(expected_periods[i] == (uint32_t)round(1000000.0 / pps));
            assert(expected_periods[i] == expected_periods[pulses - 1 - i]);
        }
        assert(expected_periods[0] == 6250 && expected_periods[199] == 2000);
    }
    if (!strcmp(test, "invalid")) {
        assert(stepper_executor_build_profile(1, NAN, 160, 200, expected_periods, 800, &waveform) != ESP_OK);
        assert(stepper_executor_build_profile(1, INFINITY, 160, 200, expected_periods, 800, &waveform) != ESP_OK);
        assert(stepper_executor_build_profile(1, 0, 160, 200, expected_periods, 800, &waveform) != ESP_OK);
        assert(stepper_executor_build_profile(801, 160, 160, 200, expected_periods, 800, &waveform) != ESP_OK);
        assert(stepper_executor_build_profile(1, 160, 160, 200, NULL, 800, &waveform) != ESP_OK);
        puts("OK"); return 0;
    }
    const stepper_executor_config_t config = { .step_gpio = 4, .dir_gpio = 5, .en_gpio = 6, .max_pulses = 800 };
    stepper_executor_t *axis = NULL;
    assert(stepper_executor_init(&config, &axis) == ESP_OK && levels[6] == 1);
    expected_pulses = pulses;
    if (!pulses) {
        assert(!waveform && stepper_executor_start(axis, 0, expected_periods, 0) != ESP_OK && !transmits);
        puts("OK"); return 0;
    }
    assert(stepper_executor_enable(axis, true) == ESP_OK && levels[6] == 0);
    assert(stepper_executor_start(axis, 0, expected_periods, pulses) == ESP_OK && transmits == 1);
    if (!strcmp(test, "old_burst") || !strcmp(test, "old_ticket")) {
        const uint32_t first = (uint32_t)atomic_load(&axis->burst_sequence);
        assert(!complete_burst(axis, first, pulses + 1)); // Host ISR does not request a yield.
        assert(stepper_executor_wait_burst(axis, first, 0) == ESP_OK);
        uint32_t second;
        assert(stepper_executor_start_burst(axis, 0, expected_periods, pulses, &second) == ESP_OK && second > first);
        assert(!complete_burst(axis, first, pulses + 1)); // Same pulse count, wrong immutable ticket.
        assert(stepper_executor_state(axis) == STEPPER_EXECUTOR_RUNNING);
        assert(stepper_executor_wait_burst(axis, first, 0) == ESP_ERR_INVALID_ARG);
        assert(stepper_executor_wait_burst(axis, second, 0) == ESP_ERR_TIMEOUT);
        complete_burst(axis, second, pulses + 1);
        assert(stepper_executor_wait_burst(axis, second, 0) == ESP_OK);
        puts("OK"); return 0;
    }
    if (!strcmp(test, "disable_fail") || !strcmp(test, "en_fail") || !strcmp(test, "step_cleanup_fail")) {
        fail_disable = true; expect_isolation = true; fail_en = !strcmp(test, "en_fail");
        fail_step_cleanup = !strcmp(test, "step_cleanup_fail");
        assert((stepper_executor_fault_cleanup(axis) == ESP_OK) == !fail_en);
        assert(stepper_executor_state(axis) == STEPPER_EXECUTOR_FAULT);
        assert(step_owned_by_rmt == fail_step_cleanup);
        if (!fail_step_cleanup) assert(levels[4] == 0);
        if (!fail_en) assert(levels[6] == 1);
        assert(stepper_executor_enable(axis, true) == ESP_ERR_INVALID_STATE);
        assert(stepper_executor_start(axis, 0, expected_periods, pulses) == ESP_ERR_INVALID_STATE);
        assert(transmits == 1);
        fail_disable = false; fail_step_cleanup = false;
        assert(stepper_executor_stop(axis) == ESP_OK);
        assert(stepper_executor_state(axis) == STEPPER_EXECUTOR_FAULT);
        assert(stepper_executor_enable(axis, true) == ESP_ERR_INVALID_STATE);
    } else if (!strcmp(test, "fault_poll") || !strcmp(test, "done_poll")) {
        const rmt_tx_done_event_data_t event = { .num_symbols = pulses + (!strcmp(test, "done_poll") ? 1 : 0) };
        callbacks.on_trans_done(axis->channel, &event, callback_context);
        assert(stepper_executor_wait(axis, 0) == (!strcmp(test, "done_poll") ? ESP_OK : ESP_ERR_INVALID_STATE));
    } else {
        assert(stepper_executor_stop(axis) == ESP_OK && levels[6] == 0 && levels[4] == 0);
        assert(stepper_executor_state(axis) == STEPPER_EXECUTOR_STOPPED && !step_owned_by_rmt);
    }
    puts("OK"); return 0;
}
