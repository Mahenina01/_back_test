#pragma once
// Identite logique et role de la couveuse, persistants (NVS).
//
// - Identifiant metier : CLOUD_INCUBATOR_ID (UUID), le « numero » de la
//   couveuse. Genere au premier demarrage (aleatoire, propre a chaque carte)
//   et garde en NVS, ou saisi localement (portail / plateforme OFFLINE). Jamais
//   compile dans le firmware : il serait identique sur toutes les cartes et
//   connu de tous. Son proprietaire le saisit dans l'espace en ligne pour
//   ajouter la couveuse a son compte. L'adresse MAC n'est jamais un
//   identifiant metier : elle ne sert qu'a acheminer les trames ESP-NOW.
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
