#pragma once

#include "protocol.h"
#include "stepper_executor.h"

// Targets [-3200, 3200] need at most 6400 pulses for endpoint-to-endpoint motion.
#define MOTION_CONTROLLER_MAX_PULSES 6400

esp_err_t motion_controller_init(const stepper_executor_config_t *yaw_config);
// One in-flight transaction only. No queue; false means not accepted.
bool motion_controller_request_yaw(const protocol_yaw_motion_t *motion, void *context);
bool motion_controller_request_stop(void *context);
