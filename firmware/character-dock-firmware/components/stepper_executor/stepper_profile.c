#include "stepper_executor.h"
#include "stepper_timing.h"

#include <math.h>

esp_err_t stepper_executor_validate_profile(const uint32_t *period_us, size_t pulse_count)
{
    if (pulse_count && !period_us) return ESP_ERR_INVALID_ARG;
    for (size_t i = 0; i < pulse_count; ++i) {
        if (period_us[i] <= STEP_HIGH_US || period_us[i] - STEP_HIGH_US > STEP_MAX_LOW_US) {
            return ESP_ERR_INVALID_ARG;
        }
    }
    return ESP_OK;
}

esp_err_t stepper_executor_build_profile(size_t pulse_count, double peak_pps, double start_pps,
                                       size_t max_ramp_pulses, uint32_t *period_us,
                                       size_t capacity, uint64_t *waveform_us)
{
    if (!waveform_us || pulse_count > capacity || (pulse_count && !period_us)) return ESP_ERR_INVALID_ARG;
    *waveform_us = 0;
    if (!pulse_count) return ESP_OK;
    if (!isfinite(peak_pps) || peak_pps <= 0 || !isfinite(start_pps) || start_pps <= 0) {
        return ESP_ERR_INVALID_ARG;
    }
    const size_t ramp = pulse_count / 4 < max_ramp_pulses ? pulse_count / 4 : max_ramp_pulses;
    const double start = fmin(peak_pps, start_pps);
    for (size_t i = 0; i < pulse_count; ++i) {
        double pps = peak_pps;
        if (ramp >= 2 && (i < ramp || i >= pulse_count - ramp)) {
            const size_t ramp_index = i < ramp ? i : pulse_count - 1 - i;
            pps = start + (peak_pps - start) * (double)ramp_index / (double)(ramp - 1);
        }
        const double period = round(1000000.0 / pps);
        if (!isfinite(period) || period < 0 || period > UINT32_MAX) return ESP_ERR_INVALID_ARG;
        period_us[i] = (uint32_t)period;
        const esp_err_t err = stepper_executor_validate_profile(&period_us[i], 1);
        if (err != ESP_OK) return err;
        if (*waveform_us > UINT64_MAX - period_us[i]) return ESP_ERR_INVALID_ARG;
        *waveform_us += period_us[i];
    }
    return ESP_OK;
}
