#include <Preferences.h>
#include "settings.h"

Settings S;
static const uint32_t PREVIOUS_MAGIC = 0xC0DE0003;
static const uint32_t MAGIC = 0xC0DE0004;

void settingsSave() {
  Preferences pr;
  if (!pr.begin("couv", false)) {
    Serial.println("Preferences: ouverture du namespace NVS 'couv' impossible.");
    return;
  }
  const size_t magicBytes = pr.putUInt("magic", MAGIC);
  const size_t configBytes = pr.putBytes("cfg", &S, sizeof(S));
  pr.end();
  if (magicBytes != sizeof(MAGIC) || configBytes != sizeof(S)) {
    Serial.println("Preferences: sauvegarde de la configuration NVS incomplete.");
  }
}

// Bornes identiques aux lignes de reglage de ui.cpp.
// Une valeur NVS corrompue ou issue d'une ancienne version ne doit jamais
// produire une consigne dangereuse (ex. intervalle de retournement nul).
static bool sanitize(Settings& s) {
  const Settings defaults;
  bool changed = false;
  auto clampF = [&](float& v, float lo, float hi, float def) {
    if (isnan(v) || v < lo || v > hi) { v = def; changed = true; }
  };
  clampF(s.tempSet, 30.0f, 40.0f, defaults.tempSet);
  clampF(s.tempHyst, 0.1f, 3.0f, defaults.tempHyst);
  clampF(s.kp, 0.0f, 100.0f, defaults.kp);
  clampF(s.ki, 0.0f, 5.0f, defaults.ki);
  clampF(s.kd, 0.0f, 200.0f, defaults.kd);
  clampF(s.humSet, 30.0f, 90.0f, defaults.humSet);
  clampF(s.humHyst, 1.0f, 15.0f, defaults.humHyst);
  if (s.turnIntervalH < 1 || s.turnIntervalH > 24) { s.turnIntervalH = defaults.turnIntervalH; changed = true; }
  if (s.fanMode > 2) { s.fanMode = defaults.fanMode; changed = true; }
  if (s.lastDir != 1 && s.lastDir != -1) { s.lastDir = defaults.lastDir; changed = true; }
  if (s.pumpMaxSec < 10 || s.pumpMaxSec > 300) { s.pumpMaxSec = defaults.pumpMaxSec; changed = true; }
  return changed;
}

void settingsBegin() {
  Preferences pr;
  if (!pr.begin("couv", false)) {
    Serial.println("Preferences: ouverture du namespace NVS 'couv' impossible; configuration par defaut conservee.");
    return;
  }
  const uint32_t storedMagic = pr.getUInt("magic", 0);
  const bool compatible = (storedMagic == MAGIC || storedMagic == PREVIOUS_MAGIC)
      && pr.getBytesLength("cfg") == sizeof(S);
  if (compatible) pr.getBytes("cfg", &S, sizeof(S));
  pr.end();
  if (storedMagic == PREVIOUS_MAGIC && compatible) S.apEnabled = false;
  const bool repaired = sanitize(S);
  if (repaired) Serial.println("Preferences: valeurs NVS hors limites remplacees par les valeurs par defaut.");
  if (!compatible || storedMagic == PREVIOUS_MAGIC || repaired) settingsSave();
}
