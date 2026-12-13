#pragma once
// Protocole MASTER <-> SLAVE sur ESP-NOW (portable, sans Arduino).
//
// Trame (<= 250 octets, limite ESP-NOW) :
//   [0] magie 0xC7  [1] version  [2] type  [3] reserve
//   [4..7]  boot du l'emetteur (aleatoire a chaque demarrage)
//   [8..11] boot du destinataire tel que connu de l'emetteur (0 en diffusion)
//   [12..15] numero de sequence de l'emetteur (strictement croissant par boot)
//   [16..]  charge utile
//   [fin-16..fin] etiquette HMAC-SHA256(cle reseau, entete|charge|MAC src|MAC dst), tronquee a 16 octets
//
// Anti-rejeu : une trame unicast doit reprendre le boot courant du destinataire
// (une trame enregistree lors d'un demarrage precedent est refusee) et sa
// sequence doit croitre. Lier les MAC a l'etiquette empeche de rediriger une
// commande vers un autre module.
#include <stddef.h>
#include <stdint.h>

namespace core {

constexpr uint8_t kMeshMagic = 0xC7;
constexpr uint8_t kMeshVersion = 1;
constexpr size_t kMeshMaxFrame = 250;
constexpr size_t kMeshHeaderLen = 16;
constexpr size_t kMeshTagLen = 16;
constexpr size_t kMeshMaxPayload = kMeshMaxFrame - kMeshHeaderLen - kMeshTagLen;  // 218
constexpr size_t kMeshKeyLen = 32;

struct MacAddr {
  uint8_t b[6];
  bool operator==(const MacAddr& o) const;
  bool operator!=(const MacAddr& o) const { return !(*this == o); }
  bool isBroadcast() const;
  bool isZero() const;
  void toHex(char out[13]) const;              // "24D7EB0A1B2C"
  static bool fromHex(const char* hex, MacAddr& out);
  static MacAddr broadcast();
};

enum class MsgType : uint8_t {
  Beacon = 1,         // MASTER -> diffusion : presence, heure, canal, etat Internet
  Live = 2,           // SLAVE -> MASTER : mesure temps reel + etat du journal
  Records = 3,        // SLAVE -> MASTER : enregistrements du journal a remonter
  RecordsAck = 4,     // MASTER -> SLAVE : enregistrements confirmes par le serveur
  Command = 5,        // MASTER -> SLAVE : commande
  CommandStatus = 6,  // SLAVE -> MASTER : etat de la commande
  Announce = 7,       // tout module -> diffusion : identite (CLOUD_INCUBATOR_ID), role, MASTER
  Assign = 8,         // MASTER -> module : associer / retirer / promouvoir / identifier
  AssignAck = 9,      // module -> MASTER : resultat de l'operation
};

// Indicateurs d'une mesure (bits de CompactReading::flags).
enum ReadingFlag : uint32_t {
  RF_HEATER = 1u << 0, RF_FAN = 1u << 1, RF_HUMIDIFIER = 1u << 2, RF_PUMP = 1u << 3,
  RF_LED = 1u << 4, RF_WATER_LOW = 1u << 5, RF_WATER_EMPTY = 1u << 6, RF_MOTOR_RUNNING = 1u << 7,
  RF_MOTOR_FAULT = 1u << 8, RF_SENSOR_FAULT = 1u << 9, RF_TEMP_HIGH = 1u << 10, RF_TEMP_LOW = 1u << 11,
  RF_TIME_VALID = 1u << 12, RF_TURN_AUTO = 1u << 13, RF_PHASE_AUTO = 1u << 14,
  RF_ENDSTOP_LEFT = 1u << 15, RF_ENDSTOP_RIGHT = 1u << 16,
  // Mode du ventilateur choisi : aucun des deux bits = automatique.
  RF_FAN_FORCE_ON = 1u << 17, RF_FAN_FORCE_OFF = 1u << 18,
};

constexpr int16_t kInvalidTemp = INT16_MIN;
constexpr uint16_t kInvalidHum = 0xFFFF;

// Mesure compacte (24 octets) : meme contenu en temps reel et dans le journal.
struct CompactReading {
  uint32_t epoch;
  int16_t tempC100;        // kInvalidTemp si sonde en defaut
  uint16_t humC10;         // kInvalidHum si sonde en defaut
  int16_t targetTempC100;
  uint8_t targetHum;
  uint8_t pwm;
  uint32_t flags;
  uint8_t turnIntervalH;
  uint8_t phase;
  uint16_t day;
  int32_t nextTurnS;       // -1 : retournement automatique inactif
};
constexpr size_t kCompactReadingLen = 24;
void encodeReading(const CompactReading& r, uint8_t* out);
void decodeReading(const uint8_t* in, CompactReading& r);

struct FrameHeader {
  MsgType type;
  uint32_t senderBoot;
  uint32_t echoBoot;
  uint32_t seq;
};

enum class FrameError : uint8_t { Ok, TooShort, BadMagic, BadVersion, TooLong, BadTag };

// Construit une trame signee. Retourne sa longueur, 0 si la charge est trop grande.
size_t encodeFrame(const uint8_t key[kMeshKeyLen], const FrameHeader& header,
                   const uint8_t* payload, size_t payloadLen,
                   const MacAddr& src, const MacAddr& dst, uint8_t* out);

FrameError decodeFrame(const uint8_t key[kMeshKeyLen], const uint8_t* data, size_t len,
                       const MacAddr& src, const MacAddr& dst,
                       FrameHeader& header, const uint8_t*& payload, size_t& payloadLen);

// Etat anti-rejeu d'un pair.
// Les identifiants de demarrage sont aleatoires et jamais reutilises : les
// precedents sont retenus pour refuser une trame enregistree avant un
// redemarrage du pair puis rejouee ensuite.
struct ReplayState {
  static constexpr size_t kRetired = 6;
  bool known = false;
  uint32_t boot = 0;
  uint32_t lastSeq = 0;
  uint32_t retired[kRetired] = {};
  uint8_t retiredNext = 0;
};
// requireEcho : la trame doit reprendre myBoot (toutes les trames unicast).
bool acceptFrame(ReplayState& state, const FrameHeader& header, uint32_t myBoot, bool requireEcho);

// ---- Commandes ----
enum class Actuator : uint8_t {
  Unknown = 0, Pump = 1, TurningMotor = 2, MixingFan = 3, DebugLed = 4, TurnAuto = 5,
  PhaseAuto = 6, TurnInterval = 7, TempSetpoint = 8, HumSetpoint = 9, SetTime = 10,
  // Entretien a distance (memes actions que la page Systeme locale).
  Reboot = 11, FactoryReset = 12, SetName = 13,
  Cycle = 14,  // debut de l'incubation (heure) ou "stop"
  Profile = 15, ProfileName = 16,  // profil d'incubation recu de l'application
  HwTest = 17,  // verification du materiel : "heater" | "fan" | "humidifier"
};
Actuator actuatorFromName(const char* name);
const char* actuatorName(Actuator a);

enum class CmdResult : uint8_t { None = 0, Received = 1, Executing = 2, Succeeded = 3, Failed = 4 };
bool isFinal(CmdResult r);
const char* cmdResultApiName(CmdResult r);  // "received" | "executing" | "acknowledged" | "failed"

enum CmdDetail : uint8_t {
  CD_NONE = 0, CD_UNSUPPORTED = 1, CD_INVALID_VALUE = 2, CD_BUSY = 3, CD_PHASE_AUTO = 4,
  CD_UNAVAILABLE = 5, CD_STORAGE = 6, CD_TIMEOUT = 7, CD_FAULT = 8, CD_UNREACHABLE = 9,
  CD_LOST = 10,  // interrogation d'une commande inconnue (module redemarre) : resultat perdu
};
const char* cmdDetailText(uint8_t detail);

constexpr size_t kCommandIdLen = 16;
constexpr size_t kMaxActionLen = 24;  // = kMaxNameLen (set_name)
bool uuidToBytes(const char* uuid, uint8_t out[kCommandIdLen]);
void bytesToUuid(const uint8_t in[kCommandIdLen], char out[37]);

// ---- Charges utiles ----
struct BeaconPayload {
  uint32_t epoch;
  bool timeValid;
  uint8_t channel;
  bool cloudOnline;
};
struct LivePayload {
  CompactReading reading;
  uint32_t journalId;
  uint32_t headSeq;     // derniere sequence ecrite dans le journal
  uint32_t ackedSeq;    // derniere sequence confirmee par le serveur
  uint32_t uptimeS;
  char fw[9];
};
struct JournalRecord {
  uint32_t seq;
  CompactReading reading;
};
constexpr size_t kMaxRecordsPerFrame = 7;
// prevSeq : sequence qui precede le premier enregistrement. Le SLAVE declare
// ainsi les trous voulus (emplacement corrompu) ; tout autre trou (trame perdue)
// est refuse par le MASTER, qui ne confirme donc jamais une mesure non recue.
// streamStart : premiere trame d'une rafale (prevSeq = dernier accuse connu).
struct RecordsPayload {
  uint32_t journalId;
  uint32_t prevSeq;
  bool streamStart;
  uint8_t count;
  JournalRecord records[kMaxRecordsPerFrame];
};
struct RecordsAckPayload {
  uint32_t journalId;
  uint32_t upToSeq;
};
struct CommandPayload {
  uint8_t id[kCommandIdLen];
  Actuator actuator;
  bool pollOnly = false;  // ne jamais executer : renvoyer seulement l'etat memorise
  char action[kMaxActionLen + 1];
};
struct CommandStatusPayload {
  uint8_t id[kCommandIdLen];
  CmdResult result;
  uint8_t detail;
};

// ---- Organisation locale (decouverte et association par identifiant logique) ----
// L'identifiant metier d'une couveuse est son CLOUD_INCUBATOR_ID (UUID, 16 octets).
// La MAC ne sert qu'a acheminer les trames ; l'utilisateur ne la saisit jamais.
constexpr size_t kIncubatorIdLen = 16;
constexpr size_t kMaxNameLen = 24;
enum class NodeRole : uint8_t { Unknown = 0, Master = 1, Slave = 2 };
const char* nodeRoleName(NodeRole r);  // "master" | "slave" | "unknown"

struct AnnouncePayload {
  uint8_t id[kIncubatorIdLen];
  NodeRole role;
  bool assigned;                        // SLAVE associe a un MASTER
  uint8_t masterId[kIncubatorIdLen];    // identifiant du MASTER (si associe)
  uint8_t channel;
  uint8_t members;                      // MASTER : nombre de SLAVES associes
  char fw[9];
  char name[kMaxNameLen + 1];
};

enum class AssignOp : uint8_t { None = 0, Join = 1, Leave = 2, BecomeMaster = 3, Identify = 4 };
const char* assignOpName(AssignOp op);  // "join" | "leave" | "promote" | "identify"
AssignOp assignOpFromName(const char* name);
bool validName(const char* name);  // <= 24 octets UTF-8, sans " \\ ni controle

enum class AssignResult : uint8_t {
  Ok = 0,
  WrongId = 1,    // l'identifiant vise n'est pas celui du module joint (table perimee)
  Refused = 2,    // module associe a un autre MASTER (retrait / promotion refuses)
  Storage = 3,    // ecriture NVS impossible
  Unsupported = 4,
  // Etats locaux du MASTER (jamais transmis par un module) :
  Timeout = 5,    // aucune reponse du module
};
const char* assignResultText(AssignResult r);

struct AssignPayload {
  uint32_t requestId;
  AssignOp op;
  uint8_t targetId[kIncubatorIdLen];   // identifiant attendu du module destinataire
  uint8_t masterId[kIncubatorIdLen];
  char masterName[kMaxNameLen + 1];
};
struct AssignAckPayload {
  uint32_t requestId;
  AssignOp op;
  AssignResult result;
};

size_t encodeAnnounce(const AnnouncePayload& p, uint8_t* out);
bool decodeAnnounce(const uint8_t* in, size_t len, AnnouncePayload& p);
size_t encodeAssign(const AssignPayload& p, uint8_t* out);
bool decodeAssign(const uint8_t* in, size_t len, AssignPayload& p);
size_t encodeAssignAck(const AssignAckPayload& p, uint8_t* out);
bool decodeAssignAck(const uint8_t* in, size_t len, AssignAckPayload& p);

size_t encodeBeacon(const BeaconPayload& p, uint8_t* out);
bool decodeBeacon(const uint8_t* in, size_t len, BeaconPayload& p);
size_t encodeLive(const LivePayload& p, uint8_t* out);
bool decodeLive(const uint8_t* in, size_t len, LivePayload& p);
size_t encodeRecords(const RecordsPayload& p, uint8_t* out);
bool decodeRecords(const uint8_t* in, size_t len, RecordsPayload& p);
size_t encodeRecordsAck(const RecordsAckPayload& p, uint8_t* out);
bool decodeRecordsAck(const uint8_t* in, size_t len, RecordsAckPayload& p);
size_t encodeCommand(const CommandPayload& p, uint8_t* out);
bool decodeCommand(const uint8_t* in, size_t len, CommandPayload& p);
size_t encodeCommandStatus(const CommandStatusPayload& p, uint8_t* out);
bool decodeCommandStatus(const uint8_t* in, size_t len, CommandStatusPayload& p);

}  // namespace core
