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
// Remise a l'etat d'usine (ecran, portail, application) : sorties coupees,
// reglages effaces puis redemarrage en couveuse neuve « A CONFIGURER ».
void scheduleFactoryReset(uint32_t delayMs);
String ip();
int clients();
}
