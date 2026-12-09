#pragma once
#include <Arduino.h>

namespace Sensors {
extern float temp, hum;
extern bool dhtOk, rtcOk;
extern bool limL, limR;
extern bool waterOk;
// Heure fiable : RTC qui n'a pas perdu l'alimentation, ou heure recue
// (serveur, MASTER, reglage manuel). Sinon les mesures sont marquees « estimees ».
extern bool timeValid;

void begin();
void update();

uint32_t nowEpoch();
void getTime(int& y, int& mo, int& d, int& h, int& mi);
void splitEpoch(uint32_t e, int& y, int& mo, int& d, int& h, int& mi);
void setTime(int y, int mo, int d, int h, int mi);
void setEpoch(uint32_t epoch);
}
