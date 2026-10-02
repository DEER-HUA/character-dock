idf_component_register(SRCS "stepper_executor.c"
                       REQUIRES esp_driver_rmt esp_driver_gpio
                       INCLUDE_DIRS "include")
