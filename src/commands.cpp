#include "commands.h"

#include <Preferences.h>
#include <ctype.h>
#include <math.h>
#include <string.h>

#include "config.h"
#include "control.h"
#include "identity.h"
#include "profile.h"
#include "net.h"
#include "sensors.h"
#include "settings.h"
#include "turner.h"

using core::Actuator;
using core::CmdResult;

namespace Commands {

LocalIncubator incubator;

static bool isOnOff(const char* action) { return strcmp(action, "on") == 0 || strcmp(action, "off") == 0; }

static bool allDigits(const char* s, size_t minLen, size_t maxLen) {
  const size_t n = strlen(s);
  if (n < minLen || n > maxLen) return false;
  for (size_t i = 0; i < n; i++) {
    if (!isdigit((unsigned char)s[i])) return false;
  }
  return true;
}

// ^\d{2}(\.\d)?$ -> dixiemes de degre
static bool parseTenths(const char* s, int& tenths) {
  if (!isdigit((unsigned char)s[0]) || !isdigit((unsigned char)s[1])) return false;
  tenths = ((s[0] - '0') * 10 + (s[1] - '0')) * 10;
  if (s[2] == '\0') return true;
  if (s[2] != '.' || !isdigit((unsigned char)s[3]) || s[4] != '\0') return false;
  tenths += s[3] - '0';
  return true;
}

static CmdResult fail(uint8_t& detail, uint8_t why) {
  detail = why;
  return CmdResult::Failed;
}

// Redemarrage / remise a l'etat d'usine demandes a distance.
// L'action porte un jeton (heure de creation de la commande cote serveur),
// memorise AVANT de redemarrer dans un espace que le formatage conserve :
// une commande relivree apres le redemarrage (resultat pas encore parvenu au
// serveur) est confirmee sans etre executee une seconde fois.
static constexpr const char* SYS_NS = "syscmd";
static constexpr uint32_t SYS_RESTART_DELAY_MS = 6000;  // laisse partir le resultat (synchro 5 s)

static bool tokenAlreadyDone(const char* token) {
  Preferences pr;
  if (!pr.begin(SYS_NS, true)) return false;
  const String last = pr.getString("tok", "");
  pr.end();
  return last.length() && last == token;
}

static bool rememberToken(const char* token) {
  Preferences pr;
  if (!pr.begin(SYS_NS, false)) return false;
  const bool ok = pr.putString("tok", token) > 0;
  pr.end();
  return ok;
}

static CmdResult systemRestart(const char* token, bool factory, uint8_t& detail) {
  if (!allDigits(token, 10, 10)) return fail(detail, core::CD_INVALID_VALUE);
  if (tokenAlreadyDone(token)) return CmdResult::Succeeded;  // deja fait avant le redemarrage
  if (!rememberToken(token)) return fail(detail, core::CD_STORAGE);
  if (factory) Net::scheduleFactoryReset(SYS_RESTART_DELAY_MS);
  else Net::scheduleRestart(SYS_RESTART_DELAY_MS);
  Serial.printf("Commande: %s dans %u s\n", factory ? "remise a l'etat d'usine" : "redemarrage",
                (unsigned)(SYS_RESTART_DELAY_MS / 1000));
  return CmdResult::Succeeded;
}

CmdResult LocalIncubator::execute(Actuator actuator, const char* action, uint8_t& detail) {
  detail = core::CD_NONE;
  if (!action) return fail(detail, core::CD_INVALID_VALUE);
  switch (actuator) {
    case Actuator::SetTime: {
      if (!allDigits(action, 10, 10)) return fail(detail, core::CD_INVALID_VALUE);
      const unsigned long epoch = strtoul(action, nullptr, 10);
      if (epoch < 1577836800UL || epoch > 4102444800UL) return fail(detail, core::CD_INVALID_VALUE);
      Sensors::setEpoch((uint32_t)epoch);
      return CmdResult::Succeeded;
    }
    case Actuator::TurnInterval: {
      if (!allDigits(action, 1, 2)) return fail(detail, core::CD_INVALID_VALUE);
      const int hours = atoi(action);
      if (hours < 1 || hours > 24) return fail(detail, core::CD_INVALID_VALUE);
      S.turnIntervalH = (uint8_t)hours;
      settingsSave();
      return CmdResult::Succeeded;
    }
    case Actuator::TurnAuto:
    case Actuator::PhaseAuto: {
      if (!isOnOff(action)) return fail(detail, core::CD_INVALID_VALUE);
      const bool on = strcmp(action, "on") == 0;
      if (actuator == Actuator::TurnAuto) S.turnAuto = on;
      else S.phaseAuto = on;
      settingsSave();
      return CmdResult::Succeeded;
    }
    case Actuator::TempSetpoint: {
      int tenths = 0;
      if (!parseTenths(action, tenths) || tenths < 300 || tenths > 400) return fail(detail, core::CD_INVALID_VALUE);
      // En phase automatique la consigne vient du programme d'incubation :
      // accepter en silence ferait croire a un changement sans effet.
      if (S.phaseAuto && Control::day > 0) return fail(detail, core::CD_PHASE_AUTO);
      S.tempSet = tenths / 10.0f;
      settingsSave();
      return CmdResult::Succeeded;
    }
    case Actuator::HumSetpoint: {
      if (!allDigits(action, 2, 2)) return fail(detail, core::CD_INVALID_VALUE);
      const int percent = atoi(action);
      if (percent < 30 || percent > 90) return fail(detail, core::CD_INVALID_VALUE);
      if (S.phaseAuto && Control::day > 0) return fail(detail, core::CD_PHASE_AUTO);
      S.humSet = (float)percent;
      settingsSave();
      return CmdResult::Succeeded;
    }
    case Actuator::MixingFan: {
      uint8_t mode;
      if (strcmp(action, "auto") == 0) mode = 0;
      else if (strcmp(action, "on") == 0) mode = 1;
      else if (strcmp(action, "off") == 0) mode = 2;
      else return fail(detail, core::CD_INVALID_VALUE);
      S.fanMode = mode;
      settingsSave();
      return CmdResult::Succeeded;
    }
    case Actuator::DebugLed:
      if (!isOnOff(action)) return fail(detail, core::CD_INVALID_VALUE);
      return Control::setDebugLed(strcmp(action, "on") == 0) ? CmdResult::Succeeded : fail(detail, core::CD_FAULT);
    case Actuator::Pump:
      if (!isOnOff(action)) return fail(detail, core::CD_INVALID_VALUE);
#if FEATURE_PUMP
      return Control::setManualPump(strcmp(action, "on") == 0) ? CmdResult::Succeeded
                                                                 : fail(detail, core::CD_FAULT);
#else
      return fail(detail, core::CD_UNAVAILABLE);
#endif
    case Actuator::TurningMotor:
      if (strcmp(action, "trigger") != 0) return fail(detail, core::CD_INVALID_VALUE);
      if (testKind_ || turnPending_ || Turner::fault || Turner::state != Turner::T_IDLE) return fail(detail, core::CD_BUSY);
      turnPending_ = true;
      turnStarted_ = false;
      turnRequestedMs_ = millis();
      turnEpochBefore_ = S.lastTurnEpoch;
      turnDirBefore_ = S.lastDir;
      Turner::requestTurn();
      return CmdResult::Executing;  // resultat reel apres la butee de fin de course
    case Actuator::Reboot:
      return systemRestart(action, false, detail);
    case Actuator::FactoryReset:
      return systemRestart(action, true, detail);
    case Actuator::Cycle: {
      // Debut de l'incubation (jour 1 a cette heure) ou arret ("stop").
      if (strcmp(action, "stop") == 0) {
        S.startEpoch = 0;
        settingsSave();
        return CmdResult::Succeeded;
      }
      if (!allDigits(action, 10, 10)) return fail(detail, core::CD_INVALID_VALUE);
      const unsigned long epoch = strtoul(action, nullptr, 10);
      if (epoch < 1577836800UL || epoch > 4102444800UL) return fail(detail, core::CD_INVALID_VALUE);
      S.startEpoch = (uint32_t)epoch;
      S.lastTurnEpoch = Sensors::nowEpoch();  // premier retournement un intervalle plus tard
      S.phaseAuto = true;                     // phases du profil actif
      S.turnAuto = true;
      S.turnIntervalH = Profiles::active.turnH;
      settingsSave();
      return CmdResult::Succeeded;
    }
    case Actuator::Profile: {
      Profile p = Profiles::active;
      if (!Profiles::parse(action, p)) return fail(detail, core::CD_INVALID_VALUE);
      Profiles::active = p;
      Profiles::save();
      if (S.startEpoch) { S.turnIntervalH = p.turnH; settingsSave(); }  // cycle en cours : intervalle du profil
      return CmdResult::Succeeded;
    }
    case Actuator::HwTest: {
      // Chauffage / humidificateur : en marche 90 s, la mesure doit monter.
      // Ventilateur : 15 s, sans capteur pour le verifier (a ecouter).
      Control::TestOut which = strcmp(action, "heater") == 0 ? Control::TEST_HEATER
                             : strcmp(action, "humidifier") == 0 ? Control::TEST_HUMIDIFIER
                             : strcmp(action, "fan") == 0 ? Control::TEST_FAN : Control::TEST_NONE;
      if (which == Control::TEST_NONE) return fail(detail, core::CD_INVALID_VALUE);
      if (turnPending_ || testKind_) return fail(detail, core::CD_BUSY);
      const bool sensorOk = Sensors::dhtOk && !isnan(Sensors::temp) && !isnan(Sensors::hum);
      if (which != Control::TEST_FAN && !sensorOk) return fail(detail, core::CD_UNAVAILABLE);
      if (which == Control::TEST_HEATER && Sensors::temp > 39.0f) return fail(detail, core::CD_BUSY);  // deja trop chaud
      if (which == Control::TEST_HUMIDIFIER && (Control::water == Control::WTR_EMPTY || Sensors::hum > 85.0f)) {
        return fail(detail, core::CD_UNAVAILABLE);
      }
      const uint32_t ms = which == Control::TEST_FAN ? 15000UL : 90000UL;
      if (!Control::startTest(which, ms)) return fail(detail, core::CD_BUSY);
      testKind_ = (uint8_t)which;
      testStart_ = which == Control::TEST_HEATER ? Sensors::temp : Sensors::hum;
      testEndMs_ = millis() + ms;
      return CmdResult::Executing;
    }
    case Actuator::ProfileName: {
      if (!core::validName(action) || strlen(action) < 2) return fail(detail, core::CD_INVALID_VALUE);
      strlcpy(Profiles::active.name, action, sizeof(Profiles::active.name));
      Profiles::save();
      return CmdResult::Succeeded;
    }
    case Actuator::SetName: {
      const char* error = Identity::setName(action);
      if (!error) return CmdResult::Succeeded;
      return fail(detail, strstr(error, "invalide") ? core::CD_INVALID_VALUE : core::CD_STORAGE);
    }
    default:
      return fail(detail, core::CD_UNSUPPORTED);
  }
}

CmdResult LocalIncubator::poll(uint8_t& detail) {
  detail = core::CD_NONE;
  if (testKind_) {
    if ((int32_t)(millis() - testEndMs_) < 0 && Control::testRunning() != Control::TEST_NONE) return CmdResult::Executing;
    const uint8_t kind = testKind_;
    testKind_ = 0;
    Control::stopTest();
    if (kind == Control::TEST_FAN) return CmdResult::Succeeded;
    const bool sensorOk = Sensors::dhtOk && !isnan(Sensors::temp) && !isnan(Sensors::hum);
    if (!sensorOk) return fail(detail, core::CD_UNAVAILABLE);
    const float rise = (kind == Control::TEST_HEATER ? Sensors::temp : Sensors::hum) - testStart_;
    const bool ok = kind == Control::TEST_HEATER ? rise >= 0.2f : rise >= 2.0f;
    Serial.printf("Verification: %s, hausse %.2f\n", kind == Control::TEST_HEATER ? "chauffage" : "humidificateur", rise);
    return ok ? CmdResult::Succeeded : fail(detail, core::CD_FAULT);
  }
  if (!turnPending_) return CmdResult::None;
  if (Turner::state == Turner::T_RUN) turnStarted_ = true;
  if (Turner::fault || Turner::state == Turner::T_FAULT) {
    turnPending_ = false;
    return fail(detail, core::CD_FAULT);  // butee non atteinte (MOTOR_TIMEOUT_MS)
  }
  // Retournement termine : butee atteinte (ou deja en butee) -> sens memorise.
  if (Turner::state == Turner::T_IDLE && (S.lastDir != turnDirBefore_ || S.lastTurnEpoch != turnEpochBefore_)) {
    turnPending_ = false;
    return CmdResult::Succeeded;
  }
  if (millis() - turnRequestedMs_ > MOTOR_TIMEOUT_MS + 10000UL) {
    turnPending_ = false;
    return fail(detail, turnStarted_ ? core::CD_TIMEOUT : core::CD_BUSY);
  }
  return CmdResult::Executing;
}

core::CompactReading LocalIncubator::reading() {
  core::CompactReading r = {};
  const bool sensorOk = Sensors::dhtOk && !isnan(Sensors::temp) && !isnan(Sensors::hum);
  r.epoch = Sensors::nowEpoch();
  r.tempC100 = sensorOk ? (int16_t)lroundf(Sensors::temp * 100.0f) : core::kInvalidTemp;
  r.humC10 = sensorOk ? (uint16_t)lroundf(Sensors::hum * 10.0f) : core::kInvalidHum;
  r.targetTempC100 = (int16_t)lroundf(Control::effTemp * 100.0f);
  r.targetHum = (uint8_t)constrain(lroundf(Control::effHum), 0L, 100L);
  r.pwm = (uint8_t)constrain(lroundf(Control::pidOut), 0L, 100L);
  uint32_t f = 0;
  if (Control::heaterOn) f |= core::RF_HEATER;
  if (Control::fanOn) f |= core::RF_FAN;
  if (Control::humOn) f |= core::RF_HUMIDIFIER;
  if (Control::pumpOn) f |= core::RF_PUMP;
  if (Control::ledOn) f |= core::RF_LED;
  if (Control::water == Control::WTR_LOW) f |= core::RF_WATER_LOW;
  if (Control::water == Control::WTR_EMPTY) f |= core::RF_WATER_EMPTY;
  if (Turner::state == Turner::T_RUN) f |= core::RF_MOTOR_RUNNING;
  if (Turner::fault) f |= core::RF_MOTOR_FAULT;
  if (!sensorOk) f |= core::RF_SENSOR_FAULT;
  if (Control::critHigh) f |= core::RF_TEMP_HIGH;
  if (Control::critLow) f |= core::RF_TEMP_LOW;
  if (Sensors::timeValid) f |= core::RF_TIME_VALID;
  if (S.turnAuto) f |= core::RF_TURN_AUTO;
  if (S.phaseAuto) f |= core::RF_PHASE_AUTO;
  if (Sensors::limL) f |= core::RF_ENDSTOP_LEFT;
  if (Sensors::limR) f |= core::RF_ENDSTOP_RIGHT;
  if (S.fanMode == 1) f |= core::RF_FAN_FORCE_ON;
  else if (S.fanMode == 2) f |= core::RF_FAN_FORCE_OFF;
  r.flags = f;
  r.turnIntervalH = S.turnIntervalH;
  r.phase = Control::phase;
  r.day = (uint16_t)constrain(Control::day, 0, 1000);
  const long next = Turner::secondsToNext();
  const long maxNext = (long)S.turnIntervalH * 3600L;
  r.nextTurnS = next < 0 ? -1 : (int32_t)(next > maxNext ? maxNext : next);
  return r;
}

}  // namespace Commands
