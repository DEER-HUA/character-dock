idf_component_register(SRCS "app_main.c"
                       PRIV_REQUIRES serial_transport protocol status_reporter motion_controller yaw_observer
                       INCLUDE_DIRS "")
