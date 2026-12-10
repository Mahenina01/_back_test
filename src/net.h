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
// Nouveau nom (1-32) et mot de passe (8-63) du point d'acces, saisis sur
// l'ecran ; enregistres puis appliques (point d'acces relance s'il est ouvert).
// Renvoie un message d'erreur, ou nullptr si c'est enregistre.
const char* saveApCredentials(const char* ssid, const char* password);
void scheduleRestart(uint32_t delayMs);  // sorties coupees puis redemarrage
// Remise a l'etat d'usine (ecran, portail, application) : sorties coupees,
// reglages effaces puis redemarrage en couveuse neuve « A CONFIGURER ».
void scheduleFactoryReset(uint32_t delayMs);
// Passage en ligne en cours (essai du Wi-Fi de la ferme) : la radio ne change
// pas de canal pendant l'essai.
bool onlineTrying();
String ip();
int clients();
}
