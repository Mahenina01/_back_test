#pragma once

#include <stddef.h>

namespace WifiConfig {
void begin();
bool configured();
const char* ssid();
const char* password();
bool save(const char* ssid, const char* password);
void connect();
}
