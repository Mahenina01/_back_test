#pragma once
#include <Arduino.h>

namespace Net {
extern bool apOn;
void begin();
void update();
void setAp(bool on);
void scheduleRestart(uint32_t delayMs);  // sorties coupees puis redemarrage
String ip();
int clients();
}
