#pragma once

#include <stdbool.h>
#include <stddef.h>

// Validate token spelling without allocation or a DOM. cJSON still checks structure.
// The explicit length includes every input byte, not a C-string terminator.
bool json_lexical_validate(const char *json, size_t length);
