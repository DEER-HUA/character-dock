#pragma once

#include "protocol.h"
#include "stepper_executor.h"

// Targets [-3200, 3200] need at most 6400 pulses for endpoint-to-endpoint motion.
#define MOTION_CONTROLLER_MAX_PULSES 6400

esp_err_t motion_controller_init(const stepper_executor_config_t *yaw_config);
// Reserve before ACK; release the worker only after the complete ACK was sent.
protocol_accept_result_t motion_controller_request_yaw(const protocol_yaw_motion_t *motion,
                                                       uint64_t *ticket, void *context);
protocol_accept_result_t motion_controller_request_stop(uint64_t *ticket, void *context);
void motion_controller_motion_replied(uint64_t ticket, bool sent, void *context);
void motion_controller_stop_replied(uint64_t ticket, bool sent, void *context);
