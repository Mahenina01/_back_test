#pragma once
// Identite logique et role de la couveuse, persistants (NVS).
//
// - Numero de la couveuse : « INCUB-XXXXXX », les 6 derniers chiffres
//   hexadecimaux de l'adresse de la carte (MAC Wi-Fi). Court, fixe, affiche sur
//   l'ecran et dans l'application ; c'est lui que l'on saisit dans l'espace en
//   ligne pour ajouter la couveuse a son compte (le serveur le retrouve par
//   l'adresse que la couveuse lui envoie).
// - Identifiant interne : CLOUD_INCUBATOR_ID (UUID). Genere au premier
//   demarrage (aleatoire, propre a chaque carte) et garde en NVS, ou repris
//   d'une autre couveuse (remplacement d'une carte en panne, historique garde).
//   Il identifie la couveuse dans les trames ESP-NOW et sur le serveur ; jamais
//   compile dans le firmware.
// - Role : MASTER ou SLAVE, choisi a l'installation depuis l'application
//   (assistant « Ajouter une couveuse ») ou le portail de secours, jamais par le
//   firmware televerse. Une couveuse neuve est « a configurer » : elle ouvre son
//   point d'acces et attend sa configuration. Le role est fixe pendant un
//   demarrage ; un changement est applique au redemarrage. La regulation de la
//   couveuse ne depend jamais du role.
#include <Arduino.h>

#include "core/mesh_protocol.h"

namespace Identity {

void begin();  // avant MeshLink::begin()

bool configured();       // role choisi (MASTER ou SLAVE)
bool isMaster();
const char* roleName();  // "master" | "slave" | "unconfigured"
const uint8_t* id();     // 16 octets
const char* idText();    // UUID en minuscules
const char* number();    // « INCUB-XXXXXX » (adresse de la carte)
const char* idSource();  // "local" | "genere"
const char* name();

// nullptr si OK, sinon message d'erreur.
const char* setName(const char* name);
const char* setId(const char* uuid);  // applique au redemarrage
const char* regenerateId();           // nouvel UUID (doublon detecte)
bool pendingRestart();                // identifiant ou role modifie
bool setRole(bool master);            // persiste ; redemarrage par l'appelant

// Cle de synchronisation en ligne : creee par la couveuse a son premier
// demarrage (256 bits aleatoires, 64 caracteres hexadecimaux) et gardee en
// NVS, meme apres une remise a l'etat d'usine. Jamais affichee ni saisie : le
// serveur l'associe au compte qui ajoute la couveuse par son numero.
// Chaine vide si le stockage NVS est indisponible.
const char* cloudKey();

}  // namespace Identity
