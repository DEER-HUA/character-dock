#include "yaw_observer.h"
#include "yaw_observer_state.h"

#include "driver/i2c_master.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#define OBSERVER_SDA_GPIO GPIO_NUM_8
#define OBSERVER_SCL_GPIO GPIO_NUM_9
#define OBSERVER_ADDRESS 0x36
#define OBSERVER_SAMPLE_MS 50
#define OBSERVER_RETRY_MS 1000
#define OBSERVER_I2C_TIMEOUT_MS 20
#define OBSERVER_LOG_PERIOD_US 1000000

_Static_assert(pdMS_TO_TICKS(OBSERVER_SAMPLE_MS) > 0, "observer period needs a tick");

static const char *TAG = "yaw_observer";
static portMUX_TYPE s_snapshot_lock = portMUX_INITIALIZER_UNLOCKED;
static yaw_observer_snapshot_t s_snapshot;
static bool s_start_requested;

static void publish(const yaw_observer_snapshot_t *snapshot)
{
    portENTER_CRITICAL(&s_snapshot_lock);
    s_snapshot = *snapshot;
    portEXIT_CRITICAL(&s_snapshot_lock);
}

bool yaw_observer_get_snapshot(yaw_observer_snapshot_t *out)
{
    if (!out) return false;
    portENTER_CRITICAL(&s_snapshot_lock);
    *out = s_snapshot;
    portEXIT_CRITICAL(&s_snapshot_lock);
    return true;
}

static esp_err_t read_sample(i2c_master_dev_handle_t device, yaw_observer_reading_t *reading)
{
    // Transmit only a register address pointer; never write configuration/BURN data.
    uint8_t reg = 0x0B;
    uint8_t angle[3];
    esp_err_t err = i2c_master_transmit_receive(device, &reg, 1, angle, sizeof(angle),
                                              OBSERVER_I2C_TIMEOUT_MS);
    if (err != ESP_OK) return err;
    reg = 0x1A;
    uint8_t diagnostic[3];
    err = i2c_master_transmit_receive(device, &reg, 1, diagnostic, sizeof(diagnostic),
                                      OBSERVER_I2C_TIMEOUT_MS);
    if (err != ESP_OK) return err;
    *reading = (yaw_observer_reading_t) {
        .status = angle[0],
        .raw = (((uint16_t)angle[1] << 8) | angle[2]) & 0x0FFFU,
        .agc = diagnostic[0],
        .magnitude = (((uint16_t)diagnostic[1] << 8) | diagnostic[2]) & 0x0FFFU,
    };
    return ESP_OK;
}

static void observer_task(void *context)
{
    (void)context;
    yaw_observer_state_t state;
    yaw_observer_state_init(&state);
    i2c_master_bus_handle_t bus = NULL;
    i2c_master_dev_handle_t device = NULL;
    const i2c_master_bus_config_t bus_config = {
        .i2c_port = -1, .sda_io_num = OBSERVER_SDA_GPIO, .scl_io_num = OBSERVER_SCL_GPIO,
        .clk_source = I2C_CLK_SRC_DEFAULT, .glitch_ignore_cnt = 7,
        // Prototype aid only; final PCB requires a deliberate external pull-up design.
        .flags.enable_internal_pullup = true,
    };
    esp_err_t err = i2c_new_master_bus(&bus_config, &bus);
    if (err != ESP_OK) goto init_failed;
    const i2c_device_config_t device_config = {
        .dev_addr_length = I2C_ADDR_BIT_LEN_7, .device_address = OBSERVER_ADDRESS,
        .scl_speed_hz = 100000,
    };
    err = i2c_master_bus_add_device(bus, &device_config, &device);
    if (err != ESP_OK) goto init_failed;
    state.snapshot.initialized = true;
    publish(&state.snapshot);

    bool probed = false;
    yaw_observer_health_t last_health = YAW_OBSERVER_STARTING;
    int64_t last_log_us = -OBSERVER_LOG_PERIOD_US;
    int64_t last_ready_us = -OBSERVER_LOG_PERIOD_US;
    int64_t last_warning_us = -OBSERVER_LOG_PERIOD_US;
    TickType_t wake = xTaskGetTickCount();
    while (true) {
        yaw_observer_reading_t reading;
        if (!probed) {
            err = i2c_master_probe(bus, OBSERVER_ADDRESS, OBSERVER_I2C_TIMEOUT_MS);
            probed = err == ESP_OK;
        }
        if (probed) err = read_sample(device, &reading);
        if (err != ESP_OK) probed = false;
        const bool was_continuous = state.snapshot.continuity_valid;
        const int64_t now = esp_timer_get_time();
        yaw_observer_state_update(&state, err == ESP_OK, err == ESP_OK ? &reading : NULL, now);
        publish(&state.snapshot);

        if (state.snapshot.health != last_health) {
            if (state.snapshot.health == YAW_OBSERVER_READY) {
                if (now - last_ready_us >= OBSERVER_LOG_PERIOD_US) {
                    ESP_LOGI(TAG, "ready; encoder-only session reference; continuity=%u",
                             (unsigned)state.snapshot.continuity_valid);
                    last_ready_us = now;
                }
            } else if (now - last_warning_us >= OBSERVER_LOG_PERIOD_US) {
                if (state.snapshot.health == YAW_OBSERVER_MAGNET_INVALID) {
                    ESP_LOGW(TAG, "invalid magnet: STATUS=0x%02X MD=%u ML=%u MH=%u; angle frozen",
                             (unsigned)state.snapshot.status, (unsigned)state.snapshot.md,
                             (unsigned)state.snapshot.ml, (unsigned)state.snapshot.mh);
                } else {
                    ESP_LOGW(TAG, "unavailable: %s; open-loop controller unaffected", esp_err_to_name(err));
                }
                last_warning_us = now;
            }
            last_health = state.snapshot.health;
        }
        if (was_continuous && !state.snapshot.continuity_valid) {
            ESP_LOGW(TAG, "sampling continuity lost; missed motion is not reconstructed");
        }
        if (state.snapshot.sample_valid && now - last_log_us >= OBSERVER_LOG_PERIOD_US) {
            ESP_LOGI(TAG, "yaw=%.2f deg RAW=%u MD=%u ML=%u MH=%u AGC=%u MAG=%u continuity=%u",
                     state.snapshot.canonical_yaw_deg, (unsigned)state.snapshot.raw,
                     (unsigned)state.snapshot.md, (unsigned)state.snapshot.ml,
                     (unsigned)state.snapshot.mh, (unsigned)state.snapshot.agc,
                     (unsigned)state.snapshot.magnitude, (unsigned)state.snapshot.continuity_valid);
            last_log_us = now;
        }
        if (!state.snapshot.available) {
            // Limit repeated probe/read failures (including driver logs) to about 1 Hz.
            vTaskDelay(pdMS_TO_TICKS(OBSERVER_RETRY_MS));
            wake = xTaskGetTickCount();
        } else if (xTaskDelayUntil(&wake, pdMS_TO_TICKS(OBSERVER_SAMPLE_MS)) == pdFALSE) {
            // Avoid catch-up spinning if the task or UART log sink was delayed.
            vTaskDelay(pdMS_TO_TICKS(OBSERVER_SAMPLE_MS));
            wake = xTaskGetTickCount();
        }
    }

init_failed:
    if (device) i2c_master_bus_rm_device(device);
    if (bus) i2c_del_master_bus(bus);
    state.snapshot.health = YAW_OBSERVER_INIT_FAILED;
    publish(&state.snapshot);
    ESP_LOGW(TAG, "initialization unavailable: %s; open-loop controller unaffected", esp_err_to_name(err));
    vTaskDelete(NULL);
}

void yaw_observer_init(void)
{
    portENTER_CRITICAL(&s_snapshot_lock);
    const bool already_started = s_start_requested;
    s_start_requested = true;
    portEXIT_CRITICAL(&s_snapshot_lock);
    if (already_started) return;
    // Lower priority than app_main/yaw_motion; this task never invokes either controller.
    if (xTaskCreate(observer_task, "yaw_observer", 4096, NULL, tskIDLE_PRIORITY, NULL) != pdPASS) {
        const yaw_observer_snapshot_t unavailable = { .health = YAW_OBSERVER_INIT_FAILED };
        publish(&unavailable);
        ESP_LOGW(TAG, "task unavailable: ESP_ERR_NO_MEM; open-loop controller unaffected");
    }
}
