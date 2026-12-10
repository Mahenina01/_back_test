#pragma once
#include <Arduino.h>

namespace Control {
enum Water : uint8_t { WTR_OK, WTR_LOW, WTR_EMPTY };

extern float pidOut;
extern float effTemp, effHum;
extern bool effTurn;
extern bool heaterOn, fanOn, humOn, pumpOn;
extern bool ledOn;
extern bool safety;
extern bool critHigh, critLow;
extern Water water;
extern uint8_t phase;
extern int day;

void begin();
void update();
void pumpPurge(uint16_t sec);
bool setManualPump(bool on);
bool setDebugLed(bool on);
// Verification du materiel : sortie forcee en marche pendant ms (chauffage
// limite par les securites, humidificateur coupe sans eau ou sans sonde).
enum TestOut : uint8_t { TEST_NONE, TEST_HEATER, TEST_FAN, TEST_HUMIDIFIER };
bool startTest(TestOut which, uint32_t ms);
void stopTest();
TestOut testRunning();
}
