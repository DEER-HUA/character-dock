idf_component_register(SRCS "app_main.c"
                       PRIV_REQUIRES driver esp_rom serial_transport protocol status_reporter
                       INCLUDE_DIRS "")
