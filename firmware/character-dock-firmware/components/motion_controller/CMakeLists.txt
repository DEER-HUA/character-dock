idf_component_register(SRCS "motion_controller.c"
                       INCLUDE_DIRS "include"
                       REQUIRES protocol stepper_executor)
