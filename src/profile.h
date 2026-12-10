#pragma once
// Profils d'incubation de la couveuse : les memes que l'application
// (web/server/defaultProfiles.js), plus le profil actif enregistre (choisi
// sur l'ecran, modifie ou recu de l'application au demarrage d'un cycle).
// Les phases automatiques (control.cpp) suivent le profil actif.
#include <Arduino.h>

struct Profile {
  char name[25];       // nom affiche (24 octets UTF-8 au plus)
  uint8_t builtin;     // index du profil integre ; PROFILE_CUSTOM si modifie / recu
  uint8_t days;        // duree de l'incubation (jours)
  float temp;          // consigne de temperature pendant l'incubation (C)
  float tempHatch;     // consigne pendant l'eclosion (apres l'arret du retournement)
  uint8_t hum1;        // humidite pendant l'incubation (%)
  uint8_t hum2;        // humidite pendant l'eclosion (%)
  uint8_t stopDay;     // dernier jour de retournement
  uint8_t turnH;       // intervalle de retournement automatique (h)
};

static constexpr uint8_t PROFILE_CUSTOM = 255;

namespace Profiles {
extern Profile active;
uint8_t count();                       // profils integres
const Profile& builtin(uint8_t index);
void begin();                          // lecture NVS (Poule par defaut)
void save();
void select(uint8_t index);            // profil integre -> profil actif
bool sanitize(Profile& p);             // bornes ; true si corrige
// "jours,temp*10,eclosion*10,hum1,hum2,arret,intervalle" (ordre « profile »).
bool parse(const char* text, Profile& out);
}
