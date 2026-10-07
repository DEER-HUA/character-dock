#include "stepper_executor.h"
#include "stepper_timing.h"

#include <stdatomic.h>
#include <stdlib.h>
#include <limits.h>

#include "driver/rmt_tx.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

#define STEP_RESOLUTION_HZ 1000000
#define DIR_SETUP_MS 10

struct stepper_executor {
    gpio_num_t step_gpio;
    gpio_num_t dir_gpio;
    gpio_num_t en_gpio;
    size_t max_pulses;
    size_t pulse_count;
    rmt_channel_handle_t channel;
    rmt_encoder_handle_t encoder;
    rmt_symbol_word_t *symbols;
    SemaphoreHandle_t done;
    atomic_int state;
    atomic_int burst_sequence;
    atomic_int completed_sequence;
    bool channel_enabled;
    bool step_gpio_reclaimed;
};

static bool complete_burst(stepper_executor_t *axis, uint32_t sequence, size_t num_symbols)
{
    if (!sequence || sequence != (uint32_t)atomic_load(&axis->burst_sequence)) return false;
    int expected = STEPPER_EXECUTOR_RUNNING;
    const int result = num_symbols == axis->pulse_count + 1
                           ? STEPPER_EXECUTOR_DONE : STEPPER_EXECUTOR_FAULT;
    if (!atomic_compare_exchange_strong(&axis->state, &expected, result)) {
        return false;
    }
    atomic_store(&axis->completed_sequence, (int)sequence);
    BaseType_t woken = pdFALSE;
    xSemaphoreGiveFromISR(axis->done, &woken);
    return woken == pdTRUE;
}

static bool on_trans_done(rmt_channel_handle_t channel, const rmt_tx_done_event_data_t *event,
                          void *user_data)
{
    (void)channel;
    stepper_executor_t *axis = user_data;
    // IDF 5.5.5 moves the descriptor to COMPLETE before invoking this callback.
    // The sole caller is pinned to this ISR's core, so it cannot start another
    // burst until this ISR returns and wait() reaps the completion token.
    const uint32_t sequence = (uint32_t)atomic_load(&axis->burst_sequence);
    return complete_burst(axis, sequence, event->num_symbols);
}

esp_err_t stepper_executor_init(const stepper_executor_config_t *config, stepper_executor_t **out)
{
    if (!config || !out || !config->max_pulses ||
        !GPIO_IS_VALID_OUTPUT_GPIO(config->step_gpio) ||
        !GPIO_IS_VALID_OUTPUT_GPIO(config->dir_gpio) ||
        !GPIO_IS_VALID_OUTPUT_GPIO(config->en_gpio) ||
        config->step_gpio == config->dir_gpio || config->step_gpio == config->en_gpio ||
        config->dir_gpio == config->en_gpio ||
        config->max_pulses > SIZE_MAX / sizeof(rmt_symbol_word_t)) {
        return ESP_ERR_INVALID_ARG;
    }
    *out = NULL;
    stepper_executor_t *axis = calloc(1, sizeof(*axis));
    if (!axis) {
        return ESP_ERR_NO_MEM;
    }
    axis->step_gpio = config->step_gpio;
    axis->dir_gpio = config->dir_gpio;
    axis->en_gpio = config->en_gpio;
    axis->max_pulses = config->max_pulses;
    atomic_init(&axis->state, STEPPER_EXECUTOR_READY);
    atomic_init(&axis->burst_sequence, 0);
    atomic_init(&axis->completed_sequence, 0);

    // Preload EN disabled before enabling its output driver.
    esp_err_t err = gpio_set_level(axis->en_gpio, 1);
    if (err != ESP_OK) {
        goto fail;
    }
    const gpio_config_t en_config = {
        .pin_bit_mask = 1ULL << axis->en_gpio,
        .mode = GPIO_MODE_OUTPUT,
        .intr_type = GPIO_INTR_DISABLE,
    };
    err = gpio_config(&en_config);
    if (err != ESP_OK) {
        goto fail;
    }
    err = gpio_set_level(axis->step_gpio, 0);
    if (err == ESP_OK) {
        err = gpio_set_level(axis->dir_gpio, 0);
    }
    if (err != ESP_OK) {
        goto fail;
    }
    const gpio_config_t step_dir_config = {
        .pin_bit_mask = (1ULL << axis->step_gpio) | (1ULL << axis->dir_gpio),
        .mode = GPIO_MODE_OUTPUT,
        .intr_type = GPIO_INTR_DISABLE,
    };
    err = gpio_config(&step_dir_config);
    if (err != ESP_OK) {
        goto fail;
    }

    axis->symbols = calloc(config->max_pulses, sizeof(*axis->symbols));
    axis->done = xSemaphoreCreateBinary();
    if (!axis->symbols || !axis->done) {
        err = ESP_ERR_NO_MEM;
        goto fail;
    }
    const rmt_tx_channel_config_t tx_config = {
        .gpio_num = axis->step_gpio,
        .clk_src = RMT_CLK_SRC_DEFAULT,
        .resolution_hz = STEP_RESOLUTION_HZ,
        .mem_block_symbols = 48,
        .trans_queue_depth = 1,
        .flags.with_dma = false,
        .flags.init_level = 0,
    };
    err = rmt_new_tx_channel(&tx_config, &axis->channel);
    if (err != ESP_OK) {
        goto fail;
    }
    const rmt_copy_encoder_config_t encoder_config = {};
    err = rmt_new_copy_encoder(&encoder_config, &axis->encoder);
    if (err != ESP_OK) {
        goto fail;
    }
    const rmt_tx_event_callbacks_t callbacks = { .on_trans_done = on_trans_done };
    err = rmt_tx_register_event_callbacks(axis->channel, &callbacks, axis);
    if (err != ESP_OK) {
        goto fail;
    }

    *out = axis;
    return ESP_OK;

fail:
    gpio_set_level(axis->en_gpio, 1);
    if (axis->encoder) {
        rmt_del_encoder(axis->encoder);
    }
    if (axis->channel) {
        rmt_del_channel(axis->channel);
    }
    if (axis->done) {
        vSemaphoreDelete(axis->done);
    }
    free(axis->symbols);
    free(axis);
    return err;
}

esp_err_t stepper_executor_enable(stepper_executor_t *axis, bool enable)
{
    if (!axis) {
        return ESP_ERR_INVALID_ARG;
    }
    if (enable && atomic_load(&axis->state) == STEPPER_EXECUTOR_FAULT) return ESP_ERR_INVALID_STATE;
    return gpio_set_level(axis->en_gpio, enable ? 0 : 1);
}

esp_err_t stepper_executor_start(stepper_executor_t *axis, int dir_level,
                                 const uint32_t *period_us, size_t pulse_count)
{
    uint32_t ticket;
    return stepper_executor_start_burst(axis, dir_level, period_us, pulse_count, &ticket);
}

esp_err_t stepper_executor_start_burst(stepper_executor_t *axis, int dir_level,
    const uint32_t *period_us, size_t pulse_count, uint32_t *burst_ticket)
{
    if (!axis || !burst_ticket || !period_us || !pulse_count || pulse_count > axis->max_pulses ||
        (dir_level != 0 && dir_level != 1)) {
        return ESP_ERR_INVALID_ARG;
    }
    const int state = atomic_load(&axis->state);
    if (state != STEPPER_EXECUTOR_READY && state != STEPPER_EXECUTOR_STOPPED) {
        return ESP_ERR_INVALID_STATE;
    }
    if (atomic_load(&axis->burst_sequence) == INT_MAX) return ESP_ERR_INVALID_STATE;
    const esp_err_t profile_err = stepper_executor_validate_profile(period_us, pulse_count);
    if (profile_err != ESP_OK) return profile_err;
    for (size_t i = 0; i < pulse_count; ++i) {
        axis->symbols[i] = (rmt_symbol_word_t) {
            .level0 = 1,
            .duration0 = STEP_HIGH_US,
            .level1 = 0,
            .duration1 = period_us[i] - STEP_HIGH_US,
        };
    }
    if (!axis->channel_enabled) {
        if (axis->step_gpio_reclaimed) {
            esp_err_t err = rmt_tx_switch_gpio(axis->channel, axis->step_gpio, false);
            if (err != ESP_OK) {
                return err;
            }
            axis->step_gpio_reclaimed = false;
        }
        esp_err_t err = rmt_enable(axis->channel);
        if (err != ESP_OK) {
            return err;
        }
        axis->channel_enabled = true;
    }
    esp_err_t err = gpio_set_level(axis->dir_gpio, dir_level);
    if (err != ESP_OK) {
        return err;
    }
    vTaskDelay(pdMS_TO_TICKS(DIR_SETUP_MS) + 1);
    xSemaphoreTake(axis->done, 0);
    axis->pulse_count = pulse_count;
    const int sequence = atomic_load(&axis->burst_sequence) + 1;
    atomic_store(&axis->burst_sequence, sequence);
    atomic_store(&axis->completed_sequence, 0);
    *burst_ticket = (uint32_t)sequence;
    atomic_store(&axis->state, STEPPER_EXECUTOR_RUNNING);
    const rmt_transmit_config_t tx_config = {
        .loop_count = 0,
        .flags.eot_level = 0,
        .flags.queue_nonblocking = 1,
    };
    err = rmt_transmit(axis->channel, axis->encoder, axis->symbols,
                       pulse_count * sizeof(*axis->symbols), &tx_config);
    if (err != ESP_OK) {
        atomic_store(&axis->state, STEPPER_EXECUTOR_FAULT);
    }
    return err;
}

esp_err_t stepper_executor_wait(stepper_executor_t *axis, TickType_t timeout_ticks)
{
    return stepper_executor_wait_burst(axis, axis ? (uint32_t)atomic_load(&axis->burst_sequence) : 0, timeout_ticks);
}

esp_err_t stepper_executor_wait_burst(stepper_executor_t *axis, uint32_t burst_ticket, TickType_t timeout_ticks)
{
    if (!axis || !burst_ticket || burst_ticket != (uint32_t)atomic_load(&axis->burst_sequence)) {
        return ESP_ERR_INVALID_ARG;
    }
    const int state = atomic_load(&axis->state);
    if (state == STEPPER_EXECUTOR_FAULT) return ESP_ERR_INVALID_STATE;
    if (state != STEPPER_EXECUTOR_RUNNING && state != STEPPER_EXECUTOR_DONE) {
        return ESP_ERR_INVALID_STATE;
    }
    if (xSemaphoreTake(axis->done, timeout_ticks) != pdTRUE) {
        return ESP_ERR_TIMEOUT;
    }
    if (atomic_load(&axis->state) != STEPPER_EXECUTOR_DONE ||
        burst_ticket != (uint32_t)atomic_load(&axis->completed_sequence)) {
        return ESP_ERR_INVALID_STATE;
    }
    atomic_store(&axis->state, STEPPER_EXECUTOR_READY);
    return ESP_OK;
}

esp_err_t stepper_executor_stop(stepper_executor_t *axis)
{
    if (!axis) {
        return ESP_ERR_INVALID_ARG;
    }
    const bool fault_latched = atomic_load(&axis->state) == STEPPER_EXECUTOR_FAULT;
    atomic_store(&axis->state, STEPPER_EXECUTOR_STOPPING);
    if (axis->channel_enabled) {
        // Only one transaction can exist, so disable cannot leave a queued successor.
        esp_err_t err = ESP_ERR_INVALID_STATE;
        for (int attempt = 0; attempt < 3; ++attempt) {
            err = rmt_disable(axis->channel);
            if (err != ESP_ERR_INVALID_STATE) {
                break;
            }
            vTaskDelay(1);
        }
        if (err != ESP_OK) {
            atomic_store(&axis->state, STEPPER_EXECUTOR_FAULT);
            gpio_set_level(axis->en_gpio, 1);
            return err;
        }
        axis->channel_enabled = false;
    }
    xSemaphoreTake(axis->done, 0);
    // gpio_set_direction() restores the GPIO matrix to a software-driven output.
    esp_err_t err = gpio_set_level(axis->step_gpio, 0);
    if (err == ESP_OK) {
        err = gpio_set_direction(axis->step_gpio, GPIO_MODE_OUTPUT);
    }
    if (err == ESP_OK) {
        axis->step_gpio_reclaimed = true;
        err = rmt_encoder_reset(axis->encoder);
    }
    if (err != ESP_OK) {
        atomic_store(&axis->state, STEPPER_EXECUTOR_FAULT);
        gpio_set_level(axis->en_gpio, 1);
    } else {
        atomic_store(&axis->state, fault_latched ? STEPPER_EXECUTOR_FAULT : STEPPER_EXECUTOR_STOPPED);
    }
    // A successful motion stop leaves EN unchanged for holding torque.
    return err;
}

esp_err_t stepper_executor_fault_cleanup(stepper_executor_t *axis)
{
    if (!axis) return ESP_ERR_INVALID_ARG;
    // EN is a dedicated GPIO output, never owned by RMT. Disable power output FIRST.
    const esp_err_t isolated = gpio_set_level(axis->en_gpio, 1);
    // Attempt RMT disable and STEP GPIO reclamation without treating them as the safety barrier.
    stepper_executor_stop(axis);
    // Even if RMT disable failed, attempt to disconnect its GPIO matrix output.
    gpio_set_level(axis->step_gpio, 0);
    if (gpio_set_direction(axis->step_gpio, GPIO_MODE_OUTPUT) == ESP_OK) {
        axis->step_gpio_reclaimed = true;
    }
    atomic_store(&axis->state, STEPPER_EXECUTOR_FAULT);
    return isolated;
}

stepper_executor_state_t stepper_executor_state(const stepper_executor_t *axis)
{
    return axis ? atomic_load(&axis->state) : STEPPER_EXECUTOR_FAULT;
}
