#pragma once
// Liaison MASTER <-> SLAVE (ESP-NOW) et journal local des mesures (LittleFS).
// Couche ESP32 autour du coeur portable src/core (teste sur l'hote).
//
// Concurrence : le coeur est utilise par la boucle principale (radio, minuterie,
// page locale) et, sur le MASTER, par la tache de synchronisation serveur.
// Tout acces passe par Guard (mutex).
#include <Arduino.h>

#include "core/mesh_nodes.h"
#include "node_role.h"

namespace MeshLink {

void begin();   // apres la mise en route du Wi-Fi
void update();  // boucle principale

class Guard {
 public:
  Guard();
  ~Guard();
  Guard(const Guard&) = delete;
  Guard& operator=(const Guard&) = delete;
};

bool radioEnabled();          // cle reseau presente et ESP-NOW initialise
const core::MacAddr& self();
uint8_t channel();
core::RecordRing& journal();  // sous Guard
core::CompactReading ownLive();  // derniere mesure locale (sous Guard)

#if NODE_ROLE_MASTER
core::MasterCore& master();   // sous Guard
void setCloudOnline(bool online);
bool cloudOnline();
void setServerTime(uint32_t epoch);  // appelee par la tache serveur
#else
core::SlaveCore& slave();     // sous Guard
#endif

// Commande depuis la page locale. targetHex vide = cette couveuse.
// Retourne false avec un message si la commande est refusee d'emblee.
bool localCommand(const char* targetHex, const char* actuator, const char* action, char idOut[37],
                  const char*& error);
bool localCommandStatus(const char* id, core::CmdResult& status, uint8_t& detail);

// Etat du reseau local pour la page web : {"role":..,"channel":..,...,"nodes":[...]}
size_t statusJson(char* out, size_t size);

}  // namespace MeshLink
