#pragma once
// Liaison MASTER <-> SLAVE (ESP-NOW) et journal local des mesures (LittleFS).
// Couche ESP32 autour du coeur portable src/core (teste sur l'hote).
//
// Le role (Identity::isMaster) est choisi localement et fixe pendant un
// demarrage. L'organisation (quelle couveuse est SLAVE de quel MASTER) est
// designee par CLOUD_INCUBATOR_ID ; la MAC ne sert qu'a acheminer les trames.
//
// Concurrence : le coeur est utilise par la boucle principale (radio, minuterie,
// page locale) et, sur le MASTER, par la tache de synchronisation serveur.
// Tout acces passe par Guard (mutex).
#include <Arduino.h>

#include "core/mesh_nodes.h"

namespace MeshLink {

void begin();   // apres Identity::begin() et la mise en route du Wi-Fi
void update();  // boucle principale

class Guard {
 public:
  Guard();
  ~Guard();
  Guard(const Guard&) = delete;
  Guard& operator=(const Guard&) = delete;
};

bool radioEnabled();          // cle reseau presente et ESP-NOW initialise
bool keyConfigured();
const core::MacAddr& self();
uint8_t channel();
core::RecordRing& journal();     // sous Guard
core::CompactReading ownLive();  // derniere mesure locale (sous Guard)
void refreshIdentity();          // nom modifie : annonces suivantes

// MASTER uniquement (Identity::isMaster()).
core::MasterCore& master();   // sous Guard
void setCloudOnline(bool online);
bool cloudOnline();
void setServerTime(uint32_t epoch);  // appelee par la tache serveur

// Commande depuis la page locale. target : CLOUD_INCUBATOR_ID (ou, pour les
// anciens clients, adresse interne) ; vide = cette couveuse.
bool localCommand(const char* target, const char* actuator, const char* action, char idOut[37],
                  const char*& error);
bool localCommandStatus(const char* id, core::CmdResult& status, uint8_t& detail);

// Etat du reseau local pour la page web : {"role":..,"id":..,"nodes":[...]}
size_t statusJson(char* out, size_t size);

// Organisation locale (MASTER) : couveuses detectees et associees.
size_t modulesJson(char* out, size_t size);
// Operation join | leave | promote | identify sur la couveuse `id`.
// Retourne false avec un message ; sinon requestId (0 : deja appliquee).
bool organise(const char* id, const char* op, uint32_t& requestId, const char*& error);
size_t organiseStatusJson(uint32_t requestId, char* out, size_t size);
// Role de CETTE couveuse (redemarrage). SLAVE -> MASTER : quitte son MASTER ;
// MASTER -> SLAVE : libere ses SLAVES. requestedMaster (SLAVE, assistant
// d'installation) : CLOUD_INCUBATOR_ID du MASTER qui l'associera.
const char* setOwnRole(bool master, const char* requestedMaster = nullptr);

// Portail de secours : cle reseau de l'installation stockee en NVS
// (prioritaire sur MESH_KEY_HEX), appliquee au redemarrage.
struct MeshConfigInfo {
  const char* keySource;  // "portail", "firmware" ou "absente"
  char fingerprint[9];    // 4 premiers octets du SHA-256 de la cle
};
void meshConfig(MeshConfigInfo& info);
const char* saveMeshKey(const char* keyHex);  // nullptr si OK
// Couveuse qui devient MASTER sans cle d'installation : cle aleatoire creee et
// enregistree (appliquee au redemarrage), pour qu'elle puisse avoir des SLAVES.
const char* ensureKey();
bool meshKeyHex(char* out, size_t size);      // cle active en hexadecimal (65 octets)
// Journal local exporte en JSON : mesures de sequence > afterSeq.
size_t journalJson(uint32_t afterSeq, size_t maxRecords, char* out, size_t size);

}  // namespace MeshLink
