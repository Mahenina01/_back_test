#include "profile.h"

#include <Preferences.h>
#include <string.h>

// Aligne sur web/server/defaultProfiles.js : temperature = milieu de la plage,
// eclosion = bas de la plage, humidites = milieu des plages, retournement 1 h.
static const Profile BUILTIN[] = {
  {"Poule", 0, 21, 37.7f, 37.5f, 50, 70, 18, 1},
  {"Canard", 1, 28, 37.5f, 37.3f, 58, 70, 25, 1},
  {"Canard de Barbarie", 2, 35, 37.5f, 37.3f, 58, 70, 32, 1},
  {"Caille", 3, 18, 37.7f, 37.5f, 50, 70, 15, 1},
  {"Pintade", 4, 28, 37.7f, 37.5f, 50, 70, 25, 1},
  {"Dinde", 5, 28, 37.6f, 37.5f, 53, 70, 25, 1},
  {"Oie", 6, 30, 37.4f, 37.3f, 58, 70, 27, 1},
};
static constexpr uint8_t COUNT = sizeof(BUILTIN) / sizeof(BUILTIN[0]);
static constexpr const char* NS = "couv";
static constexpr const char* KEY = "prof";

namespace Profiles {

Profile active = BUILTIN[0];

uint8_t count() { return COUNT; }
const Profile& builtin(uint8_t index) { return BUILTIN[index < COUNT ? index : 0]; }

bool sanitize(Profile& p) {
  bool changed = false;
  p.name[sizeof(p.name) - 1] = '\0';
  if (!p.name[0]) { strlcpy(p.name, "Profil", sizeof(p.name)); changed = true; }
  auto clampU = [&](uint8_t& v, uint8_t lo, uint8_t hi, uint8_t def) { if (v < lo || v > hi) { v = def; changed = true; } };
  auto clampF = [&](float& v, float lo, float hi, float def) { if (isnan(v) || v < lo || v > hi) { v = def; changed = true; } };
  clampU(p.days, 1, 60, 21);
  clampF(p.temp, 30.0f, 40.0f, 37.7f);
  clampF(p.tempHatch, 30.0f, 40.0f, 37.5f);
  clampU(p.hum1, 30, 90, 50);
  clampU(p.hum2, 30, 90, 70);
  clampU(p.stopDay, 1, p.days, p.days > 3 ? p.days - 3 : p.days);
  clampU(p.turnH, 1, 24, 1);
  if (p.builtin != PROFILE_CUSTOM && p.builtin >= COUNT) { p.builtin = PROFILE_CUSTOM; changed = true; }
  return changed;
}

void begin() {
  Preferences pr;
  if (pr.begin(NS, true)) {
    Profile stored;
    if (pr.getBytesLength(KEY) == sizeof(stored) && pr.getBytes(KEY, &stored, sizeof(stored)) == sizeof(stored)) {
      active = stored;
    }
    pr.end();
  }
  if (sanitize(active)) save();
}

void save() {
  Preferences pr;
  if (!pr.begin(NS, false)) return;
  pr.putBytes(KEY, &active, sizeof(active));
  pr.end();
}

void select(uint8_t index) {
  active = builtin(index);
  save();
}

bool parse(const char* text, Profile& out) {
  int days, temp10, hatch10, hum1, hum2, stop, turn;
  char extra;
  if (!text || sscanf(text, "%d,%d,%d,%d,%d,%d,%d%c", &days, &temp10, &hatch10, &hum1, &hum2, &stop, &turn, &extra) != 7) {
    return false;
  }
  if (days < 1 || days > 60 || temp10 < 300 || temp10 > 400 || hatch10 < 300 || hatch10 > 400 || hum1 < 30 ||
      hum1 > 90 || hum2 < 30 || hum2 > 90 || stop < 1 || stop > days || turn < 1 || turn > 24) {
    return false;
  }
  out.days = (uint8_t)days;
  out.temp = temp10 / 10.0f;
  out.tempHatch = hatch10 / 10.0f;
  out.hum1 = (uint8_t)hum1;
  out.hum2 = (uint8_t)hum2;
  out.stopDay = (uint8_t)stop;
  out.turnH = (uint8_t)turn;
  out.builtin = PROFILE_CUSTOM;
  return true;
}

}  // namespace Profiles
