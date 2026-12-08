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

struct MeshTiming {
  uint32_t beaconMs = 2000;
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
  // Appairage fixe : n'accepter que ce MASTER (sinon, le premier MASTER entendu
  // portant la meme cle reseau).
  void setPinnedMaster(const MacAddr& mac) { pinned_ = true; pinnedMaster_ = mac; }

  bool hasMaster() const { return hasMaster_; }
  const MacAddr& master() const { return master_; }
  bool masterReachable();
  bool cloudOnline() { return masterReachable() && beacon_.cloudOnline; }
  uint8_t channel() const { return beacon_.channel; }
  uint32_t rejectedFrames() const { return rejected_; }

 private:
  void send(MsgType type, const uint8_t* payload, size_t len);
  void sendStatus(const CommandCacheEntry& entry);
  void handleCommand(const CommandPayload& cmd);
  void pumpRecords(uint32_t now);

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

  struct Node {
    bool used = false;
    MacAddr mac = {};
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

  Node* findNode(const MacAddr& mac);
  Node* addNode(const MacAddr& mac);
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
  Outbound outbound_[kMaxOutbound];
  Outbound* localAsync_ = nullptr;
  uint32_t rejected_ = 0;
};

}  // namespace core
