#pragma once
// Identite logique et role de la couveuse, persistants (NVS).
//
// - Identifiant metier : CLOUD_INCUBATOR_ID (UUID). Ordre de priorite :
//   valeur enregistree localement (portail / plateforme OFFLINE), sinon celle
//   du firmware (cloud_secrets.h), sinon un UUID genere au premier demarrage.
//   L'adresse MAC n'est jamais un identifiant metier : elle ne sert qu'a
//   acheminer les trames ESP-NOW.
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
const char* idSource();  // "local" | "firmware" | "genere"
const char* name();

// nullptr si OK, sinon message d'erreur.
const char* setName(const char* name);
const char* setId(const char* uuid);  // applique au redemarrage
const char* regenerateId();           // nouvel UUID (doublon detecte)
bool pendingRestart();                // identifiant ou role modifie
bool setRole(bool master);            // persiste ; redemarrage par l'appelant

// Cle de synchronisation Cloud du MASTER (NVS prioritaire sur CLOUD_DEVICE_KEY).
const char* cloudKey();
const char* cloudKeySource();  // "local" | "firmware" | "absente"
const char* setCloudKey(const char* key);  // au redemarrage ; vide : valeur du firmware

}  // namespace Identity
