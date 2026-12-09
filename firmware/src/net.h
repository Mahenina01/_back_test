#pragma once
#include <Arduino.h>

namespace Net {
extern bool apOn;
void begin();
void update();
void setAp(bool on);
bool apClosedByUser();  // ferme a la demande : pas de point d'acces de secours
String apName();        // nom actuel du point d'acces
String apKey();         // mot de passe actuel du point d'acces (affiche sur l'ecran)
void scheduleRestart(uint32_t delayMs);  // sorties coupees puis redemarrage
String ip();
int clients();
}
