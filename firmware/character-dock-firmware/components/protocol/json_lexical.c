#include "json_lexical.h"

#include <string.h>

static bool is_digit(unsigned char c)
{
    return c >= '0' && c <= '9';
}

static bool is_hex(unsigned char c)
{
    return is_digit(c) || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
}

static bool is_space(unsigned char c)
{
    return c == ' ' || c == '\t' || c == '\n' || c == '\r';
}

static bool is_punctuation(unsigned char c)
{
    return c == '{' || c == '}' || c == '[' || c == ']' || c == ':' || c == ',';
}

static bool token_ends(const unsigned char *s, size_t length, size_t i)
{
    return i == length || is_space(s[i]) || is_punctuation(s[i]);
}

static bool scan_number(const unsigned char *s, size_t length, size_t *cursor)
{
    size_t i = *cursor;
    if (s[i] == '-') ++i;
    if (i == length) return false;
    if (s[i] == '0') {
        ++i;
    } else if (s[i] >= '1' && s[i] <= '9') {
        do { ++i; } while (i < length && is_digit(s[i]));
    } else {
        return false;
    }
    if (i < length && s[i] == '.') {
        ++i;
        if (i == length || !is_digit(s[i])) return false;
        do { ++i; } while (i < length && is_digit(s[i]));
    }
    if (i < length && (s[i] == 'e' || s[i] == 'E')) {
        ++i;
        if (i < length && (s[i] == '+' || s[i] == '-')) ++i;
        if (i == length || !is_digit(s[i])) return false;
        do { ++i; } while (i < length && is_digit(s[i]));
    }
    if (!token_ends(s, length, i)) return false;
    *cursor = i;
    return true;
}

static bool scan_utf8(const unsigned char *s, size_t length, size_t *cursor)
{
    const size_t i = *cursor;
    const unsigned char first = s[i];
    size_t width;
    if (first >= 0xc2 && first <= 0xdf) width = 2;
    else if (first >= 0xe0 && first <= 0xef) width = 3;
    else if (first >= 0xf0 && first <= 0xf4) width = 4;
    else return false;
    if (length - i < width) return false;
    for (size_t j = 1; j < width; ++j) {
        if (s[i + j] < 0x80 || s[i + j] > 0xbf) return false;
    }
    // Exclude overlong encodings, surrogate code points and values above U+10FFFF.
    if ((first == 0xe0 && s[i + 1] < 0xa0) ||
        (first == 0xed && s[i + 1] >= 0xa0) ||
        (first == 0xf0 && s[i + 1] < 0x90) ||
        (first == 0xf4 && s[i + 1] >= 0x90)) return false;
    *cursor += width;
    return true;
}

static bool scan_string(const unsigned char *s, size_t length, size_t *cursor)
{
    size_t i = *cursor + 1;
    while (i < length) {
        const unsigned char c = s[i++];
        if (c == '"') {
            *cursor = i;
            return true;
        }
        if (c < 0x20) return false;
        if (c == '\\') {
            if (i == length) return false;
            const unsigned char escape = s[i++];
            if (escape == 'u') {
                if (length - i < 4) return false;
                for (size_t j = 0; j < 4; ++j) {
                    if (!is_hex(s[i++])) return false;
                }
            } else if (escape != '"' && escape != '\\' && escape != '/' &&
                       escape != 'b' && escape != 'f' && escape != 'n' &&
                       escape != 'r' && escape != 't') {
                return false;
            }
        } else if (c >= 0x80) {
            --i;
            if (!scan_utf8(s, length, &i)) return false;
        }
    }
    return false;
}

bool json_lexical_validate(const char *json, size_t length)
{
    if (!json) return false;
    const unsigned char *s = (const unsigned char *)json;
    bool has_token = false;
    for (size_t i = 0; i < length;) {
        const unsigned char c = s[i];
        if (is_space(c)) {
            ++i;
            continue;
        }
        has_token = true;
        if (is_punctuation(c)) {
            ++i;
        } else if (c == '"') {
            if (!scan_string(s, length, &i)) return false;
        } else if (c == '-' || is_digit(c)) {
            if (!scan_number(s, length, &i)) return false;
        } else {
            const char *literal = c == 't' ? "true" : c == 'f' ? "false" : c == 'n' ? "null" : NULL;
            if (!literal) return false;
            const size_t width = strlen(literal);
            if (length - i < width || memcmp(s + i, literal, width) != 0) return false;
            i += width;
            if (!token_ends(s, length, i)) return false;
        }
    }
    return has_token;
}
