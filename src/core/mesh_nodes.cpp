#include "mesh_nodes.h"

#include <string.h>

namespace core {

static bool elapsed(uint32_t now, uint32_t since, uint32_t interval) {
  return (uint32_t)(now - since) >= interval;  // correct apres debordement de millis()
}

bool idEqual(const uint8_t a[kIncubatorIdLen], const uint8_t b[kIncubatorIdLen]) {
  return memcmp(a, b, kIncubatorIdLen) == 0;
}
bool idIsZero(const uint8_t id[kIncubatorIdLen]) {
  uint8_t acc = 0;
  for (size_t i = 0; i < kIncubatorIdLen; i++) acc |= id[i];
  return acc == 0;
}
static void copyName(char* dst, const char* src) {
  strncpy(dst, src ? src : "", kMaxNameLen);
  dst[kMaxNameLen] = '\0';
}

// ============================================================ CommandCache
CommandCacheEntry* CommandCache::find(const uint8_t id[kCommandIdLen]) {
  for (auto& entry : entries_) {
    if (entry.used && memcmp(entry.id, id, kCommandIdLen) == 0) return &entry;
  }
  return nullptr;
}

CommandCacheEntry* CommandCache::insert(const uint8_t id[kCommandIdLen], const CommandCacheEntry* keep) {
  if (&entries_[next_] == keep) next_ = (next_ + 1) % kSize;
  CommandCacheEntry& entry = entries_[next_];
  next_ = (next_ + 1) % kSize;
  entry = CommandCacheEntry();
  entry.used = true;
  memcpy(entry.id, id, kCommandIdLen);
  return &entry;
}

// ================================================================== SLAVE
SlaveCore::SlaveCore(const uint8_t key[kMeshKeyLen], const MacAddr& self, uint32_t bootId, const char* fw,
                     ITransport& transport, IClock& clock, IExecutor& executor, RecordRing& journal,
                     IReadingSource& source, const MeshTiming& timing)
    : self_(self), boot_(bootId), transport_(transport), clock_(clock), executor_(executor),
      journal_(journal), source_(source), timing_(timing) {
  memcpy(key_, key, kMeshKeyLen);
  memset(fw_, 0, sizeof(fw_));
  strncpy(fw_, fw ? fw : "", sizeof(fw_) - 1);
}

void SlaveCore::restoreAssignment(const MacAddr& master, const uint8_t masterId[kIncubatorIdLen],
                                  const char* masterName) {
  pinned_ = true;
  pinnedMaster_ = master;
  memcpy(masterId_, masterId, kIncubatorIdLen);
  copyName(masterName_, masterName);
}

bool SlaveCore::anchored() {
  if (masterReachable()) return true;
  return !pinned_ && heardAny_ && !elapsed(clock_.millis(), lastAnyBeaconMs_, timing_.masterLostMs);
}

ReplayState* SlaveCore::configReplay(const MacAddr& src) {
  ConfigPeer* slot = nullptr;
  for (auto& peer : configPeers_) {
    if (peer.used && peer.mac == src) {
      slot = &peer;
      break;
    }
  }
  if (!slot) {
    for (auto& peer : configPeers_) {
      if (!peer.used) {
        slot = &peer;
        break;
      }
      if (!slot || (int32_t)(peer.lastUseMs - slot->lastUseMs) < 0) slot = &peer;
    }
    *slot = ConfigPeer();
    slot->used = true;
    slot->mac = src;
  }
  slot->lastUseMs = clock_.millis();
  return &slot->replay;
}

// Un seul etat anti-rejeu par emetteur : le MASTER associe utilise
// masterReplay_, tout autre MASTER (association en cours) un emplacement dedie.
ReplayState* SlaveCore::replayFor(const MacAddr& src) {
  return (pinned_ && src == pinnedMaster_) ? &masterReplay_ : configReplay(src);
}

void SlaveCore::dropMaster() {
  hasMaster_ = false;
  master_ = MacAddr();
  beaconReplay_ = ReplayState();
  beacon_ = BeaconPayload();
  sentUpTo_ = 0;
  liveSent_ = false;
}

void SlaveCore::sendTo(const MacAddr& dst, uint32_t echoBoot, MsgType type, const uint8_t* payload, size_t len) {
  const FrameHeader header = {type, boot_, echoBoot, ++seq_};
  uint8_t frame[kMeshMaxFrame];
  const size_t frameLen = encodeFrame(key_, header, payload, len, self_, dst, frame);
  if (frameLen) transport_.send(dst, frame, frameLen);
}

void SlaveCore::announce(uint32_t now) {
  if (idIsZero(identity_.id)) return;  // sans identifiant, la couveuse ne peut pas etre associee
  if (announced_ && !elapsed(now, lastAnnounceMs_, timing_.announceMs)) return;
  AnnouncePayload info = {};
  memcpy(info.id, identity_.id, kIncubatorIdLen);
  info.role = NodeRole::Slave;
  info.assigned = pinned_;
  // Libre : MASTER choisi a l'installation (zero si aucun).
  memcpy(info.masterId, pinned_ ? masterId_ : requested_, kIncubatorIdLen);
  info.channel = radioChannel_ >= 1 && radioChannel_ <= 14 ? radioChannel_ : 1;
  info.members = 0;
  memcpy(info.fw, fw_, sizeof(info.fw));
  copyName(info.name, identity_.name);
  uint8_t payload[kMeshMaxPayload];
  const FrameHeader header = {MsgType::Announce, boot_, 0, ++seq_};
  uint8_t frame[kMeshMaxFrame];
  const MacAddr all = MacAddr::broadcast();
  const size_t frameLen = encodeFrame(key_, header, payload, encodeAnnounce(info, payload), self_, all, frame);
  if (frameLen) transport_.send(all, frame, frameLen);
  announced_ = true;
  lastAnnounceMs_ = now;
}

void SlaveCore::setRequestedMaster(const uint8_t masterId[kIncubatorIdLen]) {
  if (masterId) memcpy(requested_, masterId, kIncubatorIdLen);
  else memset(requested_, 0, kIncubatorIdLen);
  announced_ = false;
}

void SlaveCore::forgetRequest() {
  if (idIsZero(requested_)) return;
  memset(requested_, 0, kIncubatorIdLen);
  if (config_) config_->clearRequestedMaster();
}

void SlaveCore::handleAssign(const MacAddr& src, uint32_t srcBoot, const AssignPayload& request) {
  AssignAckPayload ack = {request.requestId, request.op, AssignResult::Ok};
  if (!idEqual(request.targetId, identity_.id)) {
    // La table du MASTER designe une autre couveuse : rien n'est applique.
    ack.result = AssignResult::WrongId;
  } else {
    switch (request.op) {
      case AssignOp::Join: {
        const bool same = pinned_ && src == pinnedMaster_;
        if (same && idEqual(masterId_, request.masterId) && strcmp(masterName_, request.masterName) == 0) break;
        if (config_ && !config_->saveAssignment(src, request.masterId, request.masterName)) {
          ack.result = AssignResult::Storage;
          break;
        }
        if (!same) {
          const ReplayState carried = *configReplay(src);
          dropMaster();
          pinned_ = true;
          pinnedMaster_ = src;
          masterReplay_ = carried;
        }
        memcpy(masterId_, request.masterId, kIncubatorIdLen);
        copyName(masterName_, request.masterName);
        forgetRequest();
        announced_ = false;  // nouvelle situation annoncee tout de suite
        break;
      }
      case AssignOp::Leave: {
        if (!pinned_) break;  // deja libre (retransmission)
        if (src != pinnedMaster_) {
          ack.result = AssignResult::Refused;
          break;
        }
        if (config_ && !config_->clearAssignment()) {
          ack.result = AssignResult::Storage;
          break;
        }
        const ReplayState carried = masterReplay_;
        dropMaster();
        pinned_ = false;
        pinnedMaster_ = MacAddr();
        masterReplay_ = ReplayState();
        memset(masterId_, 0, sizeof(masterId_));
        masterName_[0] = '\0';
        forgetRequest();
        *configReplay(src) = carried;
        announced_ = false;
        break;
      }
      case AssignOp::BecomeMaster:
        if (pinned_ && src != pinnedMaster_) {
          ack.result = AssignResult::Refused;
          break;
        }
        if (config_ && !config_->becomeMaster()) ack.result = AssignResult::Storage;
        break;
      case AssignOp::Identify:
        if (config_) config_->identify();
        break;
      default:
        ack.result = AssignResult::Unsupported;
        break;
    }
  }
  uint8_t payload[8];
  sendTo(src, srcBoot, MsgType::AssignAck, payload, encodeAssignAck(ack, payload));
}

bool SlaveCore::masterReachable() {
  return hasMaster_ && !elapsed(clock_.millis(), lastBeaconMs_, timing_.masterLostMs);
}

void SlaveCore::send(MsgType type, const uint8_t* payload, size_t len) {
  if (!hasMaster_) return;
  // echoBoot = demarrage courant du MASTER (appris par ses balises) : une trame
  // enregistree puis rejouee apres un redemarrage du MASTER est refusee.
  const FrameHeader header = {type, boot_, beaconReplay_.boot, ++seq_};
  uint8_t frame[kMeshMaxFrame];
  const size_t frameLen = encodeFrame(key_, header, payload, len, self_, master_, frame);
  if (frameLen) transport_.send(master_, frame, frameLen);
}

void SlaveCore::sendStatus(const CommandCacheEntry& entry) {
  if (!masterReachable()) return;  // renvoye a la prochaine retransmission du MASTER
  CommandStatusPayload status;
  memcpy(status.id, entry.id, kCommandIdLen);
  status.result = entry.result;
  status.detail = entry.detail;
  uint8_t payload[32];
  send(MsgType::CommandStatus, payload, encodeCommandStatus(status, payload));
}

void SlaveCore::handleCommand(const CommandPayload& cmd) {
  CommandCacheEntry* entry = cache_.find(cmd.id);
  if (!entry && cmd.pollOnly) {
    // Commande deja recue avant un redemarrage de ce module : son resultat est
    // inconnu, mais elle ne doit surtout pas etre executee une seconde fois.
    entry = cache_.insert(cmd.id, async_);
    entry->result = CmdResult::Failed;
    entry->detail = CD_LOST;
  }
  if (!entry) {
    // Premiere reception : execution unique. Les retransmissions suivantes
    // recoivent l'etat memorise sans re-executer.
    entry = cache_.insert(cmd.id, async_);
    uint8_t detail = CD_NONE;
    const CmdResult result = executor_.execute(cmd.actuator, cmd.action, detail);
    if (result == CmdResult::Executing) async_ = entry;
    entry->result = result;
    entry->detail = detail;
  }
  sendStatus(*entry);
}

void SlaveCore::onFrame(const MacAddr& src, const MacAddr& dst, const uint8_t* data, size_t len) {
  FrameHeader header;
  const uint8_t* payload = nullptr;
  size_t payloadLen = 0;
  if (decodeFrame(key_, data, len, src, dst, header, payload, payloadLen) != FrameError::Ok) {
    rejected_++;  // module etranger (autre cle), trame alteree ou redirigee
    return;
  }
  const uint32_t now = clock_.millis();

  if (dst.isBroadcast()) {
    if (header.type == MsgType::Announce) return;  // presentation d'un autre module
    BeaconPayload beacon;
    if (header.type != MsgType::Beacon || !decodeBeacon(payload, payloadLen, beacon)) {
      rejected_++;
      return;
    }
    if (!pinned_) {
      // Non associe : la balise d'un MASTER de l'installation cale seulement la
      // radio (decouverte) et une horloge encore invalide.
      heardAny_ = true;
      lastAnyBeaconMs_ = now;
      anyChannel_ = beacon.channel;
      if (beacon.timeValid && !clock_.timeValid()) clock_.setEpoch(beacon.epoch);
      return;
    }
    if (src != pinnedMaster_) return;
    if (!hasMaster_) {
      hasMaster_ = true;
      master_ = src;
      beaconReplay_ = ReplayState();
      sentUpTo_ = 0;
      liveSent_ = false;
    }
    if (!acceptFrame(beaconReplay_, header, boot_, false)) {
      rejected_++;
      return;
    }
    lastBeaconMs_ = now;
    beacon_ = beacon;
    if (beacon.timeValid) {
      // Une balise n'a pas d'echo : elle ne corrige une horloge deja valide que
      // si ce demarrage du MASTER a ete authentifie par une trame unicast
      // (sinon une vieille balise rejouee ferait reculer l'heure).
      const bool confirmedBoot = masterReplay_.known && masterReplay_.boot == header.senderBoot;
      if (!clock_.timeValid()) {
        clock_.setEpoch(beacon.epoch);
      } else if (confirmedBoot) {
        const uint32_t current = clock_.epoch();
        const uint32_t diff = current > beacon.epoch ? current - beacon.epoch : beacon.epoch - current;
        if (diff > 2) clock_.setEpoch(beacon.epoch);
      }
    }
    return;
  }

  if (dst != self_) return;
  if (header.type == MsgType::Assign) {
    // Association : acceptee de tout MASTER portant la cle de l'installation.
    AssignPayload request;
    if (!acceptFrame(*replayFor(src), header, boot_, true) || !decodeAssign(payload, payloadLen, request)) {
      rejected_++;
      return;
    }
    handleAssign(src, header.senderBoot, request);
    return;
  }
  if (!hasMaster_ || src != master_ || !acceptFrame(masterReplay_, header, boot_, true)) {
    rejected_++;
    return;
  }
  switch (header.type) {
    case MsgType::RecordsAck: {
      RecordsAckPayload ack;
      if (!decodeRecordsAck(payload, payloadLen, ack)) break;
      if (ack.journalId == journal_.journalId()) {
        if (ack.upToSeq > journal_.ackedSeq()) {
          journal_.ack(ack.upToSeq);
          journal_.persist();
        }
        ackSinceBurst_ = true;
      }
      break;
    }
    case MsgType::Command: {
      CommandPayload cmd;
      if (decodeCommand(payload, payloadLen, cmd)) handleCommand(cmd);
      else rejected_++;
      break;
    }
    default:
      rejected_++;
      break;
  }
}

void SlaveCore::pumpRecords(uint32_t now) {
  // Le MASTER ne relaie que s'il peut joindre le serveur : sinon les mesures
  // restent dans le journal flash du SLAVE.
  if (!beacon_.cloudOnline || journal_.pending() == 0) return;
  const uint32_t acked = journal_.ackedSeq();
  // Rafale en cours de transmission : on attend l'accuse. Un accuse partiel
  // (trame perdue) declenche un renvoi rapide ; sans accuse, renvoi apres delai.
  if (sentUpTo_ > acked) {
    const bool partialAck = ackSinceBurst_ && elapsed(now, lastRecordsMs_, timing_.recordsRetryMs);
    if (!partialAck && !elapsed(now, lastRecordsMs_, timing_.recordsResendMs)) return;
  }

  // ackedSeq >= oldestSeq - 1 (le journal avance l'accuse quand il ecrase).
  uint32_t seq = acked + 1;
  uint32_t prev = acked;
  const uint32_t head = journal_.headSeq();
  uint8_t raw[kCompactReadingLen];
  bool halt = false;
  for (int frames = 0; frames < 3 && seq <= head && !halt; frames++) {
    RecordsPayload batch;
    batch.journalId = journal_.journalId();
    batch.prevSeq = prev;
    batch.streamStart = frames == 0;
    batch.count = 0;
    while (batch.count < kMaxRecordsPerFrame && seq <= head) {
      if (!journal_.readBySeq(seq, raw)) {
        if (batch.count) break;  // un lot doit etre contigu
        if (frames > 0) {        // trou a declarer en debut de rafale suivante
          halt = true;
          break;
        }
        batch.prevSeq = seq;     // emplacement corrompu : trou declare
        seq++;
        continue;
      }
      batch.records[batch.count].seq = seq;
      decodeReading(raw, batch.records[batch.count].reading);
      batch.count++;
      seq++;
    }
    if (!batch.count) break;
    prev = batch.records[batch.count - 1].seq;
    uint8_t payload[kMeshMaxPayload];
    send(MsgType::Records, payload, encodeRecords(batch, payload));
  }
  sentUpTo_ = seq - 1;
  lastRecordsMs_ = now;
  ackSinceBurst_ = false;
}

void SlaveCore::tick() {
  const uint32_t now = clock_.millis();
  announce(now);
  if (async_) {
    uint8_t detail = CD_NONE;
    const CmdResult result = executor_.poll(detail);
    if (result != CmdResult::Executing) {
      async_->result = result;
      async_->detail = detail;
      CommandCacheEntry* done = async_;
      async_ = nullptr;
      sendStatus(*done);
    }
  }
  if (!masterReachable()) return;  // la couveuse continue seule ; rien a transmettre
  if (!liveSent_ || elapsed(now, lastLiveMs_, timing_.liveMs)) {
    LivePayload live;
    live.reading = source_.reading();
    live.journalId = journal_.journalId();
    live.headSeq = journal_.headSeq();
    live.ackedSeq = journal_.ackedSeq();
    live.uptimeS = now / 1000;
    memcpy(live.fw, fw_, sizeof(live.fw));
    uint8_t payload[64];
    send(MsgType::Live, payload, encodeLive(live, payload));
    liveSent_ = true;
    lastLiveMs_ = now;
  }
  pumpRecords(now);
}

// ================================================================= MASTER
MasterCore::MasterCore(const uint8_t key[kMeshKeyLen], const MacAddr& self, uint32_t bootId,
                       ITransport& transport, IClock& clock, IExecutor& executor, RecordRing& journal,
                       const MeshTiming& timing)
    : self_(self), boot_(bootId), transport_(transport), clock_(clock), executor_(executor),
      journal_(journal), timing_(timing) {
  memcpy(key_, key, kMeshKeyLen);
}

MasterCore::Node* MasterCore::findNode(const MacAddr& mac) {
  for (auto& node : nodes_) {
    if (node.used && node.mac == mac) return &node;
  }
  return nullptr;
}

MasterCore::Node* MasterCore::addNode(const MacAddr& mac) {
  for (auto& node : nodes_) {
    if (!node.used) {
      node = Node();
      node.used = true;
      node.mac = mac;
      return &node;
    }
  }
  return nullptr;  // capacite ESP-NOW atteinte
}

void MasterCore::removeNode(Node& node) {
  // Les mesures relayees non confirmees restent dans le journal du SLAVE
  // (garde de bout en bout) : rien n'est perdu.
  node = Node();
}

size_t MasterCore::memberCount() const {
  size_t n = 0;
  for (const auto& node : nodes_) n += node.used ? 1 : 0;
  return n;
}

bool MasterCore::restoreMember(const MacAddr& mac, const uint8_t id[kIncubatorIdLen], const char* name) {
  if (mac.isZero() || mac.isBroadcast() || mac == self_ || idIsZero(id)) return false;
  Node* node = findNode(mac);
  if (!node) node = addNode(mac);
  if (!node) return false;
  memcpy(node->id, id, kIncubatorIdLen);
  copyName(node->name, name);
  return true;
}

void MasterCore::persistMembers() {
  if (!config_) return;
  IMeshConfig::Member members[kMaxNodes];
  size_t count = 0;
  for (const auto& node : nodes_) {
    if (!node.used) continue;
    members[count].mac = node.mac;
    memcpy(members[count].id, node.id, kIncubatorIdLen);
    copyName(members[count].name, node.name);
    count++;
  }
  config_->saveMembers(members, count);
}

MasterCore::Seen* MasterCore::findSeen(const MacAddr& mac) {
  for (auto& s : seen_) {
    if (s.used && s.mac == mac) return &s;
  }
  return nullptr;
}

MasterCore::Seen* MasterCore::touchSeen(const MacAddr& mac) {
  if (Seen* s = findSeen(mac)) return s;
  Seen* slot = nullptr;
  for (auto& s : seen_) {
    if (!s.used) {
      slot = &s;
      break;
    }
    if (!slot || (int32_t)(s.lastSeenMs - slot->lastSeenMs) < 0) slot = &s;  // le plus ancien
  }
  *slot = Seen();
  slot->used = true;
  slot->mac = mac;
  return slot;
}

bool MasterCore::seenFresh(size_t i) {
  return seen_[i].used && !elapsed(clock_.millis(), seen_[i].lastSeenMs, timing_.seenFreshMs);
}

bool MasterCore::idConflict(const uint8_t id[kIncubatorIdLen], const MacAddr& mac) {
  if (idEqual(id, identity_.id) && mac != self_) return true;
  for (size_t i = 0; i < kMaxSeen; i++) {
    if (seenFresh(i) && seen_[i].mac != mac && idEqual(seen_[i].info.id, id)) return true;
  }
  for (const auto& node : nodes_) {
    if (node.used && node.mac != mac && idEqual(node.id, id)) return true;
  }
  return false;
}

bool MasterCore::findById(const uint8_t id[kIncubatorIdLen], MacAddr& mac) const {
  if (idEqual(id, identity_.id)) {
    mac = self_;
    return true;
  }
  for (const auto& node : nodes_) {
    if (node.used && idEqual(node.id, id)) {
      mac = node.mac;
      return true;
    }
  }
  return false;
}

uint32_t MasterCore::peerBoot(const MacAddr& mac) {
  if (Seen* s = findSeen(mac)) {
    if (s->broadcast.known) return s->broadcast.boot;
  }
  if (Node* node = findNode(mac)) return node->replay.boot;
  return 0;
}

void MasterCore::handleAnnounce(const MacAddr& src, const FrameHeader& header, const uint8_t* payload, size_t len) {
  AnnouncePayload info;
  if (!decodeAnnounce(payload, len, info)) {
    rejected_++;
    return;
  }
  Seen* existing = findSeen(src);
  ReplayState probe = existing ? existing->broadcast : ReplayState();
  if (!acceptFrame(probe, header, boot_, false)) {
    rejected_++;
    return;
  }
  Seen* seen = existing ? existing : touchSeen(src);
  seen->broadcast = probe;
  seen->info = info;
  seen->lastSeenMs = clock_.millis();

  Node* node = findNode(src);
  if (!node) return;
  // SLAVE associe : son nom suit le module ; s'il se dit libre ou associe a un
  // autre MASTER (reorganise depuis un autre MASTER ou son portail), il quitte
  // la liste apres deux annonces concordantes.
  const bool ours = info.role == NodeRole::Slave && info.assigned && idEqual(info.masterId, identity_.id);
  bool changed = false;
  if (!ours) {
    bool pending = false;
    for (const auto& op : configOps_) pending |= op.used && op.state == ConfigState::Pending && op.mac == src;
    if (!pending && ++node->mismatch >= 2) {
      removeNode(*node);
      persistMembers();
    }
    return;
  }
  node->mismatch = 0;
  if (!idEqual(node->id, info.id)) {
    memcpy(node->id, info.id, kIncubatorIdLen);
    changed = true;
  }
  if (strcmp(node->name, info.name) != 0) {
    copyName(node->name, info.name);
    changed = true;
  }
  if (changed) persistMembers();
}

MasterCore::ConfigOp* MasterCore::allocConfigOp() {
  ConfigOp* oldest = nullptr;
  for (auto& op : configOps_) {
    if (!op.used) return &op;
    if (op.state == ConfigState::Pending) continue;
    if (!oldest || (int32_t)(op.createdMs - oldest->createdMs) < 0) oldest = &op;
  }
  return oldest;
}

MasterCore::ConfigStart MasterCore::requestConfig(const uint8_t id[kIncubatorIdLen], AssignOp op,
                                                  uint32_t& requestId) {
  requestId = 0;
  if (op == AssignOp::None || idIsZero(id)) return ConfigStart::NotFound;
  if (idEqual(id, identity_.id)) return ConfigStart::Conflict;
  Seen* target = nullptr;
  size_t holders = 0;
  for (size_t i = 0; i < kMaxSeen; i++) {
    if (seenFresh(i) && idEqual(seen_[i].info.id, id)) {
      holders++;
      target = &seen_[i];
    }
  }
  Node* member = nullptr;
  for (auto& node : nodes_) {
    if (node.used && idEqual(node.id, id)) member = &node;
  }

  if (op == AssignOp::Leave) {
    if (!member) return ConfigStart::NotMember;
    if (!target || target->mac != member->mac) {
      // Couveuse absente (panne, hors portee) : retrait local. Si elle revient
      // en se croyant encore associee, elle sera liberee automatiquement.
      removeNode(*member);
      persistMembers();
      return ConfigStart::Done;
    }
  } else if (!target) {
    return ConfigStart::NotFound;
  }
  // Deux modules annoncent le meme CLOUD_INCUBATOR_ID : aucune association
  // tant que le doublon n'est pas corrige (risque de melanger deux couveuses).
  if (holders > 1) return ConfigStart::Conflict;
  if (member && member->mac != target->mac) return ConfigStart::Conflict;
  if (target->info.role == NodeRole::Master && op != AssignOp::Identify) return ConfigStart::IsMaster;
  if (op == AssignOp::Join && !findNode(target->mac) && memberCount() >= kMaxNodes) return ConfigStart::Full;
  for (const auto& pending : configOps_) {
    if (pending.used && pending.state == ConfigState::Pending && pending.mac == target->mac && !pending.automatic) {
      return ConfigStart::Busy;
    }
  }
  // Une liberation automatique en cours est remplacee par la demande explicite.
  for (auto& pending : configOps_) {
    if (pending.used && pending.automatic && pending.mac == target->mac) pending = ConfigOp();
  }
  ConfigOp* slot = allocConfigOp();
  if (!slot) return ConfigStart::Busy;
  *slot = ConfigOp();
  slot->used = true;
  slot->requestId = nextRequestId_++;
  if (nextRequestId_ == 0) nextRequestId_ = 1;
  slot->mac = target->mac;
  memcpy(slot->id, id, kIncubatorIdLen);
  slot->op = op;
  slot->createdMs = clock_.millis();
  sendAssign(*slot);
  requestId = slot->requestId;
  return ConfigStart::Started;
}

bool MasterCore::configStatus(uint32_t requestId, ConfigState& state, AssignResult& result, AssignOp& op) const {
  for (const auto& c : configOps_) {
    if (c.used && !c.automatic && c.requestId == requestId) {
      state = c.state;
      result = c.result;
      op = c.op;
      return true;
    }
  }
  return false;
}

void MasterCore::sendAssign(ConfigOp& op) {
  AssignPayload request = {};
  request.requestId = op.requestId;
  request.op = op.op;
  memcpy(request.targetId, op.id, kIncubatorIdLen);
  memcpy(request.masterId, identity_.id, kIncubatorIdLen);
  copyName(request.masterName, identity_.name);
  uint8_t payload[kMeshMaxPayload];
  const FrameHeader header = {MsgType::Assign, boot_, peerBoot(op.mac), ++seq_};
  uint8_t frame[kMeshMaxFrame];
  const size_t frameLen = encodeFrame(key_, header, payload, encodeAssign(request, payload), self_, op.mac, frame);
  if (frameLen) transport_.send(op.mac, frame, frameLen);
  op.sent = true;
  op.lastSendMs = clock_.millis();
}

void MasterCore::handleAssignAck(const MacAddr& src, const AssignAckPayload& ack) {
  ConfigOp* op = nullptr;
  for (auto& c : configOps_) {
    if (c.used && c.state == ConfigState::Pending && c.requestId == ack.requestId && c.mac == src && c.op == ack.op) {
      op = &c;
    }
  }
  if (!op) return;  // reponse a une retransmission deja traitee
  if (ack.result != AssignResult::Ok) {
    op->state = ConfigState::Failed;
    op->result = ack.result;
    if (op->automatic) *op = ConfigOp();
    return;
  }
  Node* node = findNode(src);
  switch (op->op) {
    case AssignOp::Join: {
      if (!node) node = addNode(src);
      if (!node) {
        op->state = ConfigState::Failed;
        op->result = AssignResult::Storage;
        return;
      }
      memcpy(node->id, op->id, kIncubatorIdLen);
      if (Seen* seen = findSeen(src)) copyName(node->name, seen->info.name);
      node->mismatch = 0;
      persistMembers();
      break;
    }
    case AssignOp::Leave:
    case AssignOp::BecomeMaster:
      if (node) {
        removeNode(*node);
        persistMembers();
      }
      break;
    default:
      break;
  }
  op->state = ConfigState::Succeeded;
  op->result = AssignResult::Ok;
  if (op->automatic) *op = ConfigOp();
}

void MasterCore::tickConfig(uint32_t now) {
  for (auto& op : configOps_) {
    if (!op.used || op.state != ConfigState::Pending) continue;
    if (elapsed(now, op.createdMs, timing_.configGiveUpMs)) {
      op.state = ConfigState::Failed;
      op.result = AssignResult::Timeout;
      if (op.automatic) op = ConfigOp();
      continue;
    }
    if (!op.sent || elapsed(now, op.lastSendMs, timing_.configRetryMs)) sendAssign(op);
  }
  // SLAVE qui se croit encore associe a ce MASTER alors qu'il a ete retire en
  // son absence : il est libere (il redevient disponible pour une association).
  size_t automatic = 0;
  for (const auto& op : configOps_) automatic += (op.used && op.automatic) ? 1 : 0;
  for (size_t i = 0; i < kMaxSeen && automatic < 2; i++) {
    if (!seenFresh(i)) continue;
    const Seen& seen = seen_[i];
    if (seen.info.role != NodeRole::Slave || !seen.info.assigned || !idEqual(seen.info.masterId, identity_.id)) continue;
    if (findNode(seen.mac)) continue;
    if (elapsed(now, seen.lastSeenMs, timing_.orphanReleaseMs)) continue;
    bool pending = false;
    for (const auto& op : configOps_) pending |= op.used && op.state == ConfigState::Pending && op.mac == seen.mac;
    if (pending) continue;
    ConfigOp* slot = allocConfigOp();
    if (!slot) break;
    *slot = ConfigOp();
    slot->used = true;
    slot->automatic = true;
    slot->requestId = nextRequestId_++;
    if (nextRequestId_ == 0) nextRequestId_ = 1;
    slot->mac = seen.mac;
    memcpy(slot->id, seen.info.id, kIncubatorIdLen);
    slot->op = AssignOp::Leave;
    slot->createdMs = now;
    sendAssign(*slot);
    automatic++;
  }
  // Couveuse configuree en SLAVE de CE MASTER par l'assistant d'installation :
  // elle l'annonce tant qu'elle est libre ; l'association est faite ici.
  for (size_t i = 0; i < kMaxSeen; i++) {
    if (!seenFresh(i)) continue;
    Seen& seen = seen_[i];
    if (seen.info.role != NodeRole::Slave || seen.info.assigned || !idEqual(seen.info.masterId, identity_.id)) continue;
    if (findNode(seen.mac)) continue;
    if (seen.joinTried && !elapsed(now, seen.lastJoinMs, timing_.joinRequestRetryMs)) continue;
    seen.joinTried = true;
    seen.lastJoinMs = now;
    uint32_t requestId = 0;
    requestConfig(seen.info.id, AssignOp::Join, requestId);
  }
}

void MasterCore::announce(uint32_t now) {
  if (idIsZero(identity_.id)) return;
  if (announced_ && !elapsed(now, lastAnnounceMs_, timing_.announceMs)) return;
  AnnouncePayload info = {};
  memcpy(info.id, identity_.id, kIncubatorIdLen);
  info.role = NodeRole::Master;
  info.assigned = false;
  info.channel = channel_ >= 1 && channel_ <= 14 ? channel_ : 1;
  info.members = (uint8_t)memberCount();
  memcpy(info.fw, identity_.fw, sizeof(info.fw));
  copyName(info.name, identity_.name);
  uint8_t payload[kMeshMaxPayload];
  const FrameHeader header = {MsgType::Announce, boot_, 0, ++seq_};
  uint8_t frame[kMeshMaxFrame];
  const MacAddr all = MacAddr::broadcast();
  const size_t frameLen = encodeFrame(key_, header, payload, encodeAnnounce(info, payload), self_, all, frame);
  if (frameLen) transport_.send(all, frame, frameLen);
  announced_ = true;
  lastAnnounceMs_ = now;
}

bool MasterCore::nodeOnline(size_t i) {
  // replay.known : au moins une trame recue depuis ce demarrage (un SLAVE
  // restaure depuis la NVS n'est pas en ligne tant qu'il ne s'est pas manifeste).
  return nodes_[i].used && nodes_[i].replay.known &&
         !elapsed(clock_.millis(), nodes_[i].lastSeenMs, timing_.nodeOfflineMs);
}

void MasterCore::send(const Node& node, MsgType type, const uint8_t* payload, size_t len) {
  const FrameHeader header = {type, boot_, node.replay.boot, ++seq_};
  uint8_t frame[kMeshMaxFrame];
  const size_t frameLen = encodeFrame(key_, header, payload, len, self_, node.mac, frame);
  if (frameLen) transport_.send(node.mac, frame, frameLen);
}

void MasterCore::sendAck(Node& node) {
  const RecordsAckPayload ack = {node.relayJournal, node.confirmedUpTo};
  uint8_t payload[8];
  send(node, MsgType::RecordsAck, payload, encodeRecordsAck(ack, payload));
}

void MasterCore::onFrame(const MacAddr& src, const MacAddr& dst, const uint8_t* data, size_t len) {
  FrameHeader header;
  const uint8_t* payload = nullptr;
  size_t payloadLen = 0;
  if (decodeFrame(key_, data, len, src, dst, header, payload, payloadLen) != FrameError::Ok) {
    rejected_++;
    return;
  }
  if (dst.isBroadcast()) {
    if (header.type == MsgType::Announce) handleAnnounce(src, header, payload, payloadLen);
    return;  // balises d'un autre MASTER : ignorees
  }
  if (dst != self_) return;
  if (header.echoBoot != boot_) {
    rejected_++;  // trame d'avant le redemarrage du MASTER (rejeu)
    return;
  }
  Node* node = findNode(src);
  if (!node) {
    // Seuls les SLAVES associes a ce MASTER transmettent mesures et etats.
    // Un module non associe ne peut que repondre a une operation d'organisation.
    Seen* seen = findSeen(src);
    AssignAckPayload ack;
    if (header.type != MsgType::AssignAck || !seen || !acceptFrame(seen->unicast, header, boot_, true) ||
        !decodeAssignAck(payload, payloadLen, ack)) {
      rejected_++;
      return;
    }
    handleAssignAck(src, ack);
    return;
  }
  if (!acceptFrame(node->replay, header, boot_, true)) {
    rejected_++;
    return;
  }
  if (header.type == MsgType::AssignAck) {
    AssignAckPayload ack;
    if (decodeAssignAck(payload, payloadLen, ack)) handleAssignAck(src, ack);
    else rejected_++;
    return;
  }
  node->lastSeenMs = clock_.millis();

  switch (header.type) {
    case MsgType::Live: {
      LivePayload live;
      if (!decodeLive(payload, payloadLen, live)) {
        rejected_++;
        return;
      }
      node->live = live;
      node->hasLive = true;
      if (node->relayCount == 0 && node->relayJournal != live.journalId) {
        node->relayJournal = live.journalId;
        node->confirmedUpTo = live.ackedSeq;
        node->relayNext = live.ackedSeq + 1;
      }
      sendAck(*node);  // confirme le lien (et l'heure de ce demarrage) au SLAVE
      break;
    }
    case MsgType::Records: {
      RecordsPayload batch;
      if (!decodeRecords(payload, payloadLen, batch)) {
        rejected_++;
        return;
      }
      if (batch.journalId != node->relayJournal) {
        if (node->relayCount) return;  // l'ancien journal doit d'abord etre transmis
        node->relayJournal = batch.journalId;
        node->confirmedUpTo = 0;
        node->relayNext = 1;
      }
      // Debut de rafale, fenetre vide : le SLAVE repart de son dernier accuse
      // (eventuellement apres un trou qu'il declare lui-meme).
      if (batch.streamStart && node->relayCount == 0) {
        const uint32_t base = batch.prevSeq > node->confirmedUpTo ? batch.prevSeq : node->confirmedUpTo;
        node->relayNext = base + 1;
      }
      // Trou non declare (trame precedente perdue) : lot refuse, le SLAVE renverra.
      const bool chained = batch.prevSeq < node->relayNext;
      bool alreadyConfirmed = false;
      for (uint8_t i = 0; chained && i < batch.count; i++) {
        const JournalRecord& record = batch.records[i];
        if (record.seq <= node->confirmedUpTo) {
          alreadyConfirmed = true;  // accuse perdu : on le renvoie
          continue;
        }
        if (record.seq < node->relayNext) continue;  // deja en attente d'envoi
        if (record.seq > node->relayNext || node->relayCount == kRelayWindow) break;
        node->relay[node->relayCount++] = record;
        node->relayNext++;
      }
      if (alreadyConfirmed) sendAck(*node);
      break;
    }
    case MsgType::CommandStatus: {
      CommandStatusPayload status;
      if (!decodeCommandStatus(payload, payloadLen, status)) {
        rejected_++;
        return;
      }
      Outbound* out = findOutbound(status.id);
      // Seul le module destinataire peut faire avancer l'etat de sa commande.
      if (out && !out->local && out->target == src) updateStatus(*out, status.result, status.detail);
      break;
    }
    default:
      rejected_++;
      break;
  }
}

MasterCore::Outbound* MasterCore::findOutbound(const uint8_t id[kCommandIdLen]) {
  for (auto& out : outbound_) {
    if (out.used && memcmp(out.id, id, kCommandIdLen) == 0) return &out;
  }
  return nullptr;
}

MasterCore::Outbound* MasterCore::allocOutbound() {
  Outbound* oldest = nullptr;
  for (auto& out : outbound_) {
    if (!out.used) return &out;
    // Reutilisable : etat final deja transmis au serveur (ou commande locale).
    const bool settled = isFinal(out.status) && (!out.report || out.reported == out.status);
    if (settled && (!oldest || (int32_t)(out.createdMs - oldest->createdMs) < 0)) oldest = &out;
  }
  return oldest;
}

MasterCore::Submit MasterCore::submit(const uint8_t id[kCommandIdLen], const MacAddr& target, Actuator actuator,
                                      const char* action, bool reportToCloud, bool pollOnly) {
  if (findOutbound(id)) return Submit::Duplicate;  // relivraison du serveur
  Outbound* out = allocOutbound();
  if (!out) return Submit::Full;  // non confirmee : le serveur la relivrera
  *out = Outbound();
  out->used = true;
  memcpy(out->id, id, kCommandIdLen);
  out->target = target;
  out->actuator = actuator;
  out->local = (target == self_);
  out->report = reportToCloud;
  out->pollOnly = pollOnly && !out->local;
  if (pollOnly && out->local) {
    // Commande locale recue avant le redemarrage du MASTER : jamais re-executee.
    out->started = true;
    out->status = CmdResult::Failed;
    out->detail = CD_LOST;
    return Submit::Accepted;
  }
  out->createdMs = clock_.millis();
  const size_t actionLen = action ? strnlen(action, kMaxActionLen + 1) : 0;
  if (actuator == Actuator::Unknown) {
    out->status = CmdResult::Failed;
    out->detail = CD_UNSUPPORTED;
    return Submit::Invalid;
  }
  if (actionLen == 0 || actionLen > kMaxActionLen) {
    out->status = CmdResult::Failed;
    out->detail = CD_INVALID_VALUE;
    return Submit::Invalid;
  }
  memcpy(out->action, action, actionLen);
  out->action[actionLen] = '\0';
  return Submit::Accepted;
}

bool MasterCore::commandStatus(const uint8_t id[kCommandIdLen], CmdResult& status, uint8_t& detail) const {
  for (const auto& out : outbound_) {
    if (out.used && memcmp(out.id, id, kCommandIdLen) == 0) {
      status = out.status;
      detail = out.detail;
      return true;
    }
  }
  return false;
}

void MasterCore::updateStatus(Outbound& out, CmdResult result, uint8_t detail) {
  // Etats monotones : jamais de retour en arriere, jamais apres un etat final.
  if (isFinal(out.status) || (uint8_t)result <= (uint8_t)out.status) return;
  out.status = result;
  out.detail = detail;
}

void MasterCore::tickCommands(uint32_t now) {
  for (auto& out : outbound_) {
    if (!out.used || isFinal(out.status)) continue;
    if (out.local) {
      uint8_t detail = CD_NONE;
      if (!out.started) {
        out.started = true;
        const CmdResult result = executor_.execute(out.actuator, out.action, detail);
        if (result == CmdResult::Executing) localAsync_ = &out;
        updateStatus(out, result, detail);
      } else if (localAsync_ == &out) {
        const CmdResult result = executor_.poll(detail);
        if (result != CmdResult::Executing) {
          localAsync_ = nullptr;
          updateStatus(out, result, detail);
        }
      }
      continue;
    }
    const uint32_t age = now - out.createdMs;
    const bool urgent = out.actuator == Actuator::TurningMotor || out.actuator == Actuator::Pump;
    const uint32_t giveUp = urgent ? timing_.urgentGiveUpMs : timing_.commandGiveUpMs;
    if (out.status == CmdResult::None && age >= giveUp) {
      // Un retournement tardif est pire qu'un retournement manque : abandon.
      out.dropped = true;
      updateStatus(out, CmdResult::Failed, CD_UNREACHABLE);
      continue;
    }
    if (out.status != CmdResult::None && age >= timing_.commandResultMs) {
      updateStatus(out, CmdResult::Failed, CD_TIMEOUT);
      continue;
    }
    // Avant reception : retransmission rapide ; apres : interrogation (le SLAVE
    // repond avec l'etat memorise, sans re-executer).
    const uint32_t interval = out.status == CmdResult::None ? timing_.commandRetryMs : timing_.commandPollMs;
    if (out.sends && !elapsed(now, out.lastSendMs, interval)) continue;
    Node* node = findNode(out.target);
    if (!node || !node->replay.known || elapsed(now, node->lastSeenMs, timing_.nodeOfflineMs)) continue;
    CommandPayload cmd;
    memcpy(cmd.id, out.id, kCommandIdLen);
    cmd.actuator = out.actuator;
    cmd.pollOnly = out.pollOnly;
    memcpy(cmd.action, out.action, sizeof(cmd.action));
    uint8_t payload[48];
    send(*node, MsgType::Command, payload, encodeCommand(cmd, payload));
    out.lastSendMs = now;
    out.sends++;
  }
}

void MasterCore::tick() {
  const uint32_t now = clock_.millis();
  if (!beaconSent_ || elapsed(now, lastBeaconMs_, timing_.beaconMs)) {
    const BeaconPayload beacon = {clock_.epoch(), clock_.timeValid(), channel_, cloudOnline_};
    uint8_t payload[16];
    const size_t payloadLen = encodeBeacon(beacon, payload);
    const FrameHeader header = {MsgType::Beacon, boot_, 0, ++seq_};
    uint8_t frame[kMeshMaxFrame];
    const MacAddr all = MacAddr::broadcast();
    const size_t frameLen = encodeFrame(key_, header, payload, payloadLen, self_, all, frame);
    if (frameLen) transport_.send(all, frame, frameLen);
    beaconSent_ = true;
    lastBeaconMs_ = now;
  }
  announce(now);
  tickConfig(now);
  tickCommands(now);
}

void MasterCore::collect(UploadPlan& plan, size_t maxRecords, const RecordFn& onRecord, const UpdateFn& onUpdate) {
  plan = UploadPlan();
  size_t remaining = maxRecords;
  for (auto& node : nodes_) {
    if (!node.used || !node.relayCount || !remaining || plan.itemCount >= kMaxNodes) continue;
    const size_t n = node.relayCount < remaining ? node.relayCount : remaining;
    for (size_t i = 0; i < n; i++) onRecord(node.mac, node.relayJournal, node.relay[i]);
    plan.items[plan.itemCount++] = {node.mac, node.relayJournal, node.relay[n - 1].seq};
    remaining -= n;
  }
  if (journal_.ready() && journal_.pending() && remaining) {
    uint32_t seq = journal_.ackedSeq() + 1;
    if (journal_.count() && seq < journal_.oldestSeq()) seq = journal_.oldestSeq();
    const uint32_t first = seq;
    uint8_t raw[kCompactReadingLen];
    for (; seq <= journal_.headSeq() && remaining; seq++) {
      if (!journal_.readBySeq(seq, raw)) continue;  // emplacement corrompu : ignore
      JournalRecord record;
      record.seq = seq;
      decodeReading(raw, record.reading);
      onRecord(self_, journal_.journalId(), record);
      remaining--;
    }
    if (seq > first) {
      plan.hasOwn = true;
      plan.ownUpTo = seq - 1;
    }
  }
  for (auto& out : outbound_) {
    if (plan.updateCount >= kMaxOutbound) break;
    if (!out.used || !out.report || out.status == CmdResult::None || out.status == out.reported) continue;
    auto& update = plan.updates[plan.updateCount++];
    memcpy(update.id, out.id, kCommandIdLen);
    update.status = out.status;
    onUpdate(out.id, out.status, out.detail);
  }
}

void MasterCore::uploadSucceeded(const UploadPlan& plan) {
  for (size_t i = 0; i < plan.itemCount; i++) {
    const auto& item = plan.items[i];
    Node* node = findNode(item.mac);
    if (!node || node->relayJournal != item.journalId) continue;
    uint8_t keep = 0;
    for (uint8_t r = 0; r < node->relayCount; r++) {
      if (node->relay[r].seq > item.upTo) node->relay[keep++] = node->relay[r];
    }
    node->relayCount = keep;
    if (item.upTo > node->confirmedUpTo) node->confirmedUpTo = item.upTo;
    sendAck(*node);  // le SLAVE peut maintenant oublier ces mesures
  }
  if (plan.hasOwn) {
    journal_.ack(plan.ownUpTo);
    journal_.persist();
  }
  for (size_t i = 0; i < plan.updateCount; i++) {
    Outbound* out = findOutbound(plan.updates[i].id);
    if (out && (uint8_t)plan.updates[i].status > (uint8_t)out->reported) out->reported = plan.updates[i].status;
  }
}

}  // namespace core
