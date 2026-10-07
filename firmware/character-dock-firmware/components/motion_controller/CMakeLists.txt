idf_component_register(SRCS "motion_controller.c" "motion_transaction.c"
                       INCLUDE_DIRS "include"
                       REQUIRES protocol stepper_executor esp_timer yaw_feedback)
