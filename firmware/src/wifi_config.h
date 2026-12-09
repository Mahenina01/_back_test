#pragma once

#include <stddef.h>

namespace WifiConfig {
void begin();
bool configured();
const char* ssid();
const char* password();
bool save(const char* ssid, const char* password);
// essai : passage en ligne demande depuis l'application, quel que soit le role
// (la couveuse ne devient MASTER qu'une fois le Wi-Fi joint, voir Net).
void connect(bool essai = false);
}
