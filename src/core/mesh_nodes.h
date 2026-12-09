#pragma once
// Logique MASTER / SLAVE (portable, testee sur l'hote par simulation).
//
// Garde des donnees « de bout en bout » : chaque module conserve ses mesures
// dans son propre journal flash jusqu'a ce que le SERVEUR les ait confirmees.
// Le MASTER ne fait que relayer (en RAM) : une coupure d'Internet, un
// redemarrage du MASTER ou la perte d'une trame ne fait perdre aucune mesure,
// et le serveur elimine les doublons (module, journal, sequence).
//
// Commandes : le MASTER retransmet une commande au SLAVE jusqu'a obtenir un
// etat final ; le SLAVE ne l'execute qu'une fois (cache des identifiants) et
// renvoie l'etat memorise a chaque retransmission.
#include <functional>
#include <stddef.h>
#include <stdint.h>

#include "mesh_protocol.h"
#include "record_ring.h"

namespace core {

class ITransport {
 public:
  virtual ~ITransport() {}
  virtual bool send(const MacAddr& dst, const uint8_t* data, size_t len) = 0;
};

class IClock {
 public:
  virtual ~IClock() {}
  virtual uint32_t millis() = 0;
  virtual uint32_t epoch() = 0;
  virtual bool timeValid() = 0;
  virtual void setEpoch(uint32_t epoch) = 0;
};

// Execution des commandes sur la couveuse locale (controle, reglages, moteur).
class IExecutor {
 public:
  virtual ~IExecutor() {}
  // Executing : resultat final obtenu plus tard via poll() (ex. retournement).
  virtual CmdResult execute(Actuator actuator, const char* action, uint8_t& detail) = 0;
  virtual CmdResult poll(uint8_t& detail) = 0;
};

class IReadingSource {
 public:
  virtual ~IReadingSource() {}
  virtual CompactReading reading() = 0;
};

// Persistance de l'organisation locale (NVS sur l'ESP32, memoire dans les tests).
// Sans configuration (nullptr), les operations sont seulement appliquees en RAM.
class IMeshConfig {
 public:
  struct Member {
    MacAddr mac;                          // interne : acheminement ESP-NOW
    uint8_t id[kIncubatorIdLen];          // identifiant metier (CLOUD_INCUBATOR_ID)
    char name[kMaxNameLen + 1];
  };
  virtual ~IMeshConfig() {}
  // Module SLAVE
  virtual bool saveAssignment(const MacAddr& master, const uint8_t masterId[kIncubatorIdLen],
                              const char* masterName) = 0;
  virtual bool clearAssignment() = 0;
  virtual bool becomeMaster() = 0;  // persiste le role ; redemarrage par la couche ESP32
  virtual void identify() = 0;      // signal visuel et sonore sur la couveuse
  // MASTER choisi a l'installation (assistant) : oublie une fois associe.
  virtual void clearRequestedMaster() {}
  // MASTER
  virtual bool saveMembers(const Member* members, size_t count) = 0;
};

// Identite logique d'une couveuse.
struct Identity {
  uint8_t id[kIncubatorIdLen] = {};
  char name[kMaxNameLen + 1] = {};
  char fw[9] = {};
};
bool idEqual(const uint8_t a[kIncubatorIdLen], const uint8_t b[kIncubatorIdLen]);
bool idIsZero(const uint8_t id[kIncubatorIdLen]);

struct MeshTiming {
  uint32_t beaconMs = 2000;
  uint32_t announceMs = 3000;         // presentation (decouverte locale)
  uint32_t seenFreshMs = 15000;       // module considere detecte
  uint32_t joinRequestRetryMs = 10000; // demande d'association (assistant) : relance
  uint32_t configRetryMs = 1000;      // operation d'organisation sans reponse
  uint32_t configGiveUpMs = 10000;
  uint32_t orphanReleaseMs = 5000;    // MASTER : libere un SLAVE qui le croit encore son MASTER
  uint32_t liveMs = 5000;
  uint32_t masterLostMs = 10000;      // SLAVE : MASTER considere absent
  uint32_t masterSwitchMs = 60000;    // SLAVE : delai avant d'adopter un autre MASTER
  uint32_t nodeOfflineMs = 15000;     // MASTER : SLAVE considere hors ligne
  uint32_t recordsResendMs = 15000;   // SLAVE : renvoi faute d'accuse
  uint32_t recordsRetryMs = 2000;     // SLAVE : renvoi apres un accuse partiel
  uint32_t commandRetryMs = 1000;     // avant reception
  uint32_t commandPollMs = 3000;      // apres reception, jusqu'a l'etat final
  uint32_t commandGiveUpMs = 120000;  // < expiration serveur (5 livraisons x 30 s)
  uint32_t urgentGiveUpMs = 60000;    // retournement / pompe
  uint32_t commandResultMs = 300000;  // recue mais sans etat final : echec (delai)
};

struct CommandCacheEntry {
  bool used = false;
  uint8_t id[kCommandIdLen] = {};
  CmdResult result = CmdResult::None;
  uint8_t detail = 0;
};

class CommandCache {
 public:
  static constexpr size_t kSize = 24;
  CommandCacheEntry* find(const uint8_t id[kCommandIdLen]);
  // N'evince jamais `keep` (commande en cours d'execution).
  CommandCacheEntry* insert(const uint8_t id[kCommandIdLen], const CommandCacheEntry* keep);

 private:
  CommandCacheEntry entries_[kSize];
  size_t next_ = 0;
};

// ===================================================================== SLAVE
class SlaveCore {
 public:
  SlaveCore(const uint8_t key[kMeshKeyLen], const MacAddr& self, uint32_t bootId, const char* fw,
            ITransport& transport, IClock& clock, IExecutor& executor, RecordRing& journal,
            IReadingSource& source, const MeshTiming& timing = MeshTiming());

  void onFrame(const MacAddr& src, const MacAddr& dst, const uint8_t* data, size_t len);
  void tick();

  void setIdentity(const Identity& identity) { identity_ = identity; }
  const Identity& identity() const { return identity_; }
  void setConfig(IMeshConfig* config) { config_ = config; }
  // Association memorisee (NVS) : ce module n'echange qu'avec ce MASTER.
  // Sans association, il se presente (Announce) et attend qu'un MASTER de la
  // meme installation l'associe : il n'adopte jamais un MASTER de lui-meme.
  void restoreAssignment(const MacAddr& master, const uint8_t masterId[kIncubatorIdLen], const char* masterName);
  // MASTER choisi par l'utilisateur dans l'assistant d'installation : annonce
  // tant que la couveuse est libre ; ce MASTER (et lui seul) l'associe alors.
  void setRequestedMaster(const uint8_t masterId[kIncubatorIdLen]);
  const uint8_t* requestedMaster() const { return requested_; }
  bool assigned() const { return pinned_; }
  const uint8_t* masterId() const { return masterId_; }
  const char* masterName() const { return masterName_; }
  // Radio calee sur le canal d'un MASTER (le sien, ou n'importe lequel s'il
  // n'est pas encore associe) : inutile de balayer les canaux.
  bool anchored();
  void setRadioChannel(uint8_t channel) { radioChannel_ = channel; }

  bool hasMaster() const { return hasMaster_; }
  const MacAddr& master() const { return master_; }
  bool masterReachable();
  bool cloudOnline() { return masterReachable() && beacon_.cloudOnline; }
  uint8_t channel() const { return beacon_.channel; }
  uint32_t rejectedFrames() const { return rejected_; }

 private:
  void send(MsgType type, const uint8_t* payload, size_t len);
  void sendTo(const MacAddr& dst, uint32_t echoBoot, MsgType type, const uint8_t* payload, size_t len);
  void sendStatus(const CommandCacheEntry& entry);
  void handleCommand(const CommandPayload& cmd);
  void handleAssign(const MacAddr& src, uint32_t srcBoot, const AssignPayload& request);
  void dropMaster();
  void forgetRequest();
  void announce(uint32_t now);
  void pumpRecords(uint32_t now);
  ReplayState* configReplay(const MacAddr& src);
  ReplayState* replayFor(const MacAddr& src);

  uint8_t key_[kMeshKeyLen];
  MacAddr self_;
  uint32_t boot_;
  char fw_[9];
  ITransport& transport_;
  IClock& clock_;
  IExecutor& executor_;
  RecordRing& journal_;
  IReadingSource& source_;
  MeshTiming timing_;

  bool hasMaster_ = false;
  MacAddr master_ = {};
  bool pinned_ = false;
  MacAddr pinnedMaster_ = {};
  uint8_t masterId_[kIncubatorIdLen] = {};
  uint8_t requested_[kIncubatorIdLen] = {};
  char masterName_[kMaxNameLen + 1] = {};
  Identity identity_;
  IMeshConfig* config_ = nullptr;
  uint32_t lastAnnounceMs_ = 0;
  bool announced_ = false;
  uint32_t lastAnyBeaconMs_ = 0;
  bool heardAny_ = false;
  uint8_t anyChannel_ = 0;
  uint8_t radioChannel_ = 1;
  struct ConfigPeer {
    bool used = false;
    MacAddr mac = {};
    ReplayState replay;
    uint32_t lastUseMs = 0;
  };
  ConfigPeer configPeers_[4];          // MASTER(s) autres que le sien (association)
  ReplayState masterReplay_;   // trames unicast du MASTER (echo obligatoire)
  ReplayState beaconReplay_;   // balises diffusees
  uint32_t lastBeaconMs_ = 0;
  BeaconPayload beacon_ = {};
  uint32_t seq_ = 0;
  uint32_t lastLiveMs_ = 0;
  bool liveSent_ = false;
  uint32_t sentUpTo_ = 0;
  uint32_t lastRecordsMs_ = 0;
  bool ackSinceBurst_ = false;
  CommandCache cache_;
  CommandCacheEntry* async_ = nullptr;
  uint32_t rejected_ = 0;
};

// ==================================================================== MASTER
class MasterCore {
 public:
  static constexpr size_t kMaxNodes = 19;           // 20 pairs ESP-NOW dont la diffusion
  static constexpr size_t kRelayWindow = 3 * kMaxRecordsPerFrame;
  static constexpr size_t kMaxOutbound = 24;

  static constexpr size_t kMaxSeen = 24;
  static constexpr size_t kMaxConfigOps = 6;

  // SLAVE associe a ce MASTER (persistant).
  struct Node {
    bool used = false;
    MacAddr mac = {};
    uint8_t id[kIncubatorIdLen] = {};
    char name[kMaxNameLen + 1] = {};
    uint8_t mismatch = 0;          // annonces consecutives le disant associe ailleurs
    ReplayState replay;
    uint32_t lastSeenMs = 0;
    bool hasLive = false;
    LivePayload live = {};
    uint32_t relayJournal = 0;
    uint32_t relayNext = 1;        // prochaine sequence attendue (lot contigu)
    uint32_t confirmedUpTo = 0;    // derniere sequence confirmee par le serveur
    uint8_t relayCount = 0;
    JournalRecord relay[kRelayWindow];
  };

  enum class Submit : uint8_t { Accepted, Duplicate, Full, Invalid };

  // Module detecte par ses annonces (y compris les autres MASTER).
  struct Seen {
    bool used = false;
    MacAddr mac = {};
    AnnouncePayload info = {};
    ReplayState broadcast;   // annonces
    ReplayState unicast;     // reponses d'un module non associe
    uint32_t lastSeenMs = 0;
    uint32_t lastJoinMs = 0;  // derniere association demandee par ce module
    bool joinTried = false;
  };

  enum class ConfigStart : uint8_t {
    Started,     // operation envoyee, resultat via configStatus()
    Done,        // appliquee immediatement (retrait d'un SLAVE absent)
    NotFound,    // aucun module detecte avec cet identifiant
    Conflict,    // identifiant porte par plusieurs modules (ou par ce MASTER)
    IsMaster,    // le module est un MASTER : a retrograder sur son interface
    NotMember,   // retrait d'une couveuse non associee a ce MASTER
    Full,        // 19 SLAVES au plus (pairs ESP-NOW)
    Busy,        // trop d'operations en cours
  };
  enum class ConfigState : uint8_t { Pending, Succeeded, Failed };

  struct UploadPlan {
    struct Item { MacAddr mac; uint32_t journalId; uint32_t upTo; };
    Item items[kMaxNodes];
    size_t itemCount = 0;
    bool hasOwn = false;
    uint32_t ownUpTo = 0;
    struct Update { uint8_t id[kCommandIdLen]; CmdResult status; };
    Update updates[kMaxOutbound];
    size_t updateCount = 0;
  };

  MasterCore(const uint8_t key[kMeshKeyLen], const MacAddr& self, uint32_t bootId,
             ITransport& transport, IClock& clock, IExecutor& executor, RecordRing& journal,
             const MeshTiming& timing = MeshTiming());

  void onFrame(const MacAddr& src, const MacAddr& dst, const uint8_t* data, size_t len);
  void tick();
  void setIdentity(const Identity& identity) { identity_ = identity; }
  const Identity& identity() const { return identity_; }
  void setConfig(IMeshConfig* config) { config_ = config; }
  // SLAVE associe memorise (NVS), restaure au demarrage.
  bool restoreMember(const MacAddr& mac, const uint8_t id[kIncubatorIdLen], const char* name);

  // Organisation locale, toujours designee par l'identifiant de la couveuse.
  ConfigStart requestConfig(const uint8_t id[kIncubatorIdLen], AssignOp op, uint32_t& requestId);
  bool configStatus(uint32_t requestId, ConfigState& state, AssignResult& result, AssignOp& op) const;
  // Identifiant porte par un autre module que `mac` (ou par ce MASTER).
  bool idConflict(const uint8_t id[kIncubatorIdLen], const MacAddr& mac);
  size_t seenCapacity() const { return kMaxSeen; }
  const Seen& seen(size_t i) const { return seen_[i]; }
  bool seenFresh(size_t i);
  size_t memberCount() const;
  // Commande locale adressee par identifiant (plateforme OFFLINE).
  bool findById(const uint8_t id[kIncubatorIdLen], MacAddr& mac) const;

  void setCloudOnline(bool online) { cloudOnline_ = online; }
  void setChannel(uint8_t channel) { channel_ = channel; }

  // Commande du serveur (reportToCloud) ou de l'interface locale.
  // pollOnly : interrogation demandee par le serveur (commande deja recue).
  Submit submit(const uint8_t id[kCommandIdLen], const MacAddr& target, Actuator actuator,
                const char* action, bool reportToCloud, bool pollOnly = false);
  bool commandStatus(const uint8_t id[kCommandIdLen], CmdResult& status, uint8_t& detail) const;

  const MacAddr& self() const { return self_; }
  size_t nodeCapacity() const { return kMaxNodes; }
  const Node& node(size_t i) const { return nodes_[i]; }
  bool nodeOnline(size_t i);
  uint32_t nodeAgeMs(size_t i) { return clock_.millis() - nodes_[i].lastSeenMs; }
  uint32_t rejectedFrames() const { return rejected_; }

  // Prepare un envoi au serveur : enregistrements (SLAVES puis MASTER) et
  // etats de commandes. Rien n'est oublie avant uploadSucceeded().
  using RecordFn = std::function<void(const MacAddr&, uint32_t journalId, const JournalRecord&)>;
  using UpdateFn = std::function<void(const uint8_t* id, CmdResult status, uint8_t detail)>;
  void collect(UploadPlan& plan, size_t maxRecords, const RecordFn& onRecord, const UpdateFn& onUpdate);
  void uploadSucceeded(const UploadPlan& plan);

 private:
  struct Outbound {
    bool used = false;
    uint8_t id[kCommandIdLen] = {};
    MacAddr target = {};
    Actuator actuator = Actuator::Unknown;
    char action[kMaxActionLen + 1] = {};
    bool local = false;
    bool report = false;
    bool pollOnly = false;
    bool dropped = false;          // abandonnee (module injoignable) : jamais executee ensuite
    bool started = false;          // commande locale lancee
    CmdResult status = CmdResult::None;
    CmdResult reported = CmdResult::None;
    uint8_t detail = 0;
    uint32_t createdMs = 0;
    uint32_t lastSendMs = 0;
    uint32_t sends = 0;
  };

  struct ConfigOp {
    bool used = false;
    uint32_t requestId = 0;
    MacAddr mac = {};
    uint8_t id[kIncubatorIdLen] = {};
    AssignOp op = AssignOp::None;
    ConfigState state = ConfigState::Pending;
    AssignResult result = AssignResult::Ok;
    uint32_t createdMs = 0;
    uint32_t lastSendMs = 0;
    bool sent = false;
    bool automatic = false;   // liberation d'un SLAVE orphelin (pas de suivi)
  };

  Node* findNode(const MacAddr& mac);
  Node* addNode(const MacAddr& mac);
  Seen* findSeen(const MacAddr& mac);
  Seen* touchSeen(const MacAddr& mac);
  ConfigOp* allocConfigOp();
  void handleAnnounce(const MacAddr& src, const FrameHeader& header, const uint8_t* payload, size_t len);
  void handleAssignAck(const MacAddr& src, const AssignAckPayload& ack);
  void sendAssign(ConfigOp& op);
  void tickConfig(uint32_t now);
  void announce(uint32_t now);
  void persistMembers();
  void removeNode(Node& node);
  uint32_t peerBoot(const MacAddr& mac);
  Outbound* findOutbound(const uint8_t id[kCommandIdLen]);
  Outbound* allocOutbound();
  void send(const Node& node, MsgType type, const uint8_t* payload, size_t len);
  void sendAck(Node& node);
  void updateStatus(Outbound& out, CmdResult result, uint8_t detail);
  void tickCommands(uint32_t now);

  uint8_t key_[kMeshKeyLen];
  MacAddr self_;
  uint32_t boot_;
  ITransport& transport_;
  IClock& clock_;
  IExecutor& executor_;
  RecordRing& journal_;
  MeshTiming timing_;
  bool cloudOnline_ = false;
  uint8_t channel_ = 1;
  uint32_t seq_ = 0;
  uint32_t lastBeaconMs_ = 0;
  bool beaconSent_ = false;
  Node nodes_[kMaxNodes];
  Seen seen_[kMaxSeen];
  ConfigOp configOps_[kMaxConfigOps];
  uint32_t nextRequestId_ = 1;
  Identity identity_;
  IMeshConfig* config_ = nullptr;
  uint32_t lastAnnounceMs_ = 0;
  bool announced_ = false;
  Outbound outbound_[kMaxOutbound];
  Outbound* localAsync_ = nullptr;
  uint32_t rejected_ = 0;
};

}  // namespace core
