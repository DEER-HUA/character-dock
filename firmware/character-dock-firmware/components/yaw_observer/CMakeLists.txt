idf_component_register(SRCS "yaw_observer.c" "yaw_observer_state.c"
                       INCLUDE_DIRS "include"
                       PRIV_REQUIRES esp_driver_i2c esp_timer)
