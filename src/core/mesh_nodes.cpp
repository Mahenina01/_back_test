#include "mesh_nodes.h"

#include <string.h>

namespace core {

static bool elapsed(uint32_t now, uint32_t since, uint32_t interval) {
  return (uint32_t)(now - since) >= interval;  // correct apres debordement de millis()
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
    BeaconPayload beacon;
    if (header.type != MsgType::Beacon || !decodeBeacon(payload, payloadLen, beacon)) {
      rejected_++;
      return;
    }
    if (pinned_ && src != pinnedMaster_) return;
    if (hasMaster_ && src != master_ && !elapsed(now, lastBeaconMs_, timing_.masterSwitchMs)) return;
    if (!hasMaster_ || src != master_) {
      hasMaster_ = true;
      master_ = src;
      masterReplay_ = ReplayState();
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

bool MasterCore::nodeOnline(size_t i) {
  return nodes_[i].used && !elapsed(clock_.millis(), nodes_[i].lastSeenMs, timing_.nodeOfflineMs);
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
  if (dst != self_) return;  // balises d'un autre MASTER : ignorees
  if (header.echoBoot != boot_) {
    rejected_++;  // trame d'avant le redemarrage du MASTER (rejeu)
    return;
  }
  Node* node = findNode(src);
  if (!node) {
    if (header.type != MsgType::Live && header.type != MsgType::Records) {
      rejected_++;
      return;
    }
    node = addNode(src);
    if (!node) {
      rejected_++;
      return;
    }
  }
  if (!acceptFrame(node->replay, header, boot_, true)) {
    rejected_++;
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
