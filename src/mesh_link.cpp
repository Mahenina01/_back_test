#include "mesh_link.h"

#include <LittleFS.h>
#include <Preferences.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_random.h>
#include <esp_wifi.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/semphr.h>

#include "commands.h"
#include "core/sync_json.h"
#include "config.h"
#include "sensors.h"

#if __has_include("secrets.h")
#include "secrets.h"
#endif
// Cle reseau ESP-NOW : 64 caracteres hexadecimaux, propre a CHAQUE installation
// (MASTER et SLAVES d'un meme proprietaire). Sans cle, la radio reste coupee :
// la couveuse fonctionne seule et aucun module etranger ne peut s'y connecter.
#ifndef MESH_KEY_HEX
#define MESH_KEY_HEX ""
#endif
// Optionnel (SLAVE) : n'accepter que ce MASTER, ex. "24D7EB0A1B2C".
#ifndef MESH_MASTER_MAC
#define MESH_MASTER_MAC ""
#endif

namespace MeshLink {
using namespace core;

static constexpr uint32_t JOURNAL_CAPACITY = 2400;  // 40 h a une mesure par minute
static constexpr uint32_t JOURNAL_PERIOD_MS = 60000;
static constexpr const char* JOURNAL_PATH = "/journal.bin";
static constexpr uint32_t CHANNEL_HOP_MS = 2500;    // > periode des balises (2 s)
static constexpr size_t RX_QUEUE_LEN = 16;

// ---------------------------------------------------------------- Stockage
class LfsStorage : public Storage {
 public:
  bool open(size_t size) {
    if (!LittleFS.begin(true)) {
      Serial.println("Journal: LittleFS indisponible, mesures non conservees hors ligne");
      return false;
    }
    if (LittleFS.exists(JOURNAL_PATH)) {
      File existing = LittleFS.open(JOURNAL_PATH, "r");
      const size_t current = existing ? existing.size() : 0;
      existing.close();
      if (current != size) LittleFS.remove(JOURNAL_PATH);
    }
    if (!LittleFS.exists(JOURNAL_PATH)) {
      File created = LittleFS.open(JOURNAL_PATH, "w");
      if (!created) return false;
      uint8_t blank[256];
      memset(blank, 0xFF, sizeof(blank));
      for (size_t written = 0; written < size;) {
        const size_t n = (size - written) < sizeof(blank) ? (size - written) : sizeof(blank);
        if (created.write(blank, n) != n) {
          created.close();
          LittleFS.remove(JOURNAL_PATH);
          Serial.println("Journal: espace flash insuffisant");
          return false;
        }
        written += n;
      }
      created.close();
    }
    file_ = LittleFS.open(JOURNAL_PATH, "r+");
    return (bool)file_;
  }
  bool read(uint32_t offset, void* buffer, size_t len) override {
    return file_ && file_.seek(offset) && file_.read(static_cast<uint8_t*>(buffer), len) == len;
  }
  bool write(uint32_t offset, const void* buffer, size_t len) override {
    return file_ && file_.seek(offset) && file_.write(static_cast<const uint8_t*>(buffer), len) == len;
  }
  bool flush() override {
    if (!file_) return false;
    file_.flush();
    return true;
  }

 private:
  File file_;
};

// ------------------------------------------------------- Horloge / radio
class EspClock : public IClock {
 public:
  uint32_t millis() override { return ::millis(); }
  uint32_t epoch() override { return Sensors::nowEpoch(); }
  bool timeValid() override { return Sensors::timeValid; }
  void setEpoch(uint32_t epoch) override {
    Sensors::setEpoch(epoch);
    Serial.printf("Mesh: heure recue du MASTER (%lu)\n", (unsigned long)epoch);
  }
};

struct RxFrame {
  uint8_t src[6];
  uint8_t len;
  uint8_t data[kMeshMaxFrame];
};

static uint8_t meshKey[kMeshKeyLen];
static bool radioOn = false;
static MacAddr selfMac;
static SemaphoreHandle_t mutex = nullptr;
static QueueHandle_t rxQueue = nullptr;
static LfsStorage storage;
static RecordRing ring;
static EspClock espClock;
static CompactReading lastLive = {};
static uint32_t lastJournalMs = 0;
static uint32_t lastLiveMs = 0;
static uint8_t currentChannel = 1;

// Pairs ESP-NOW (20 au maximum) : le moins recemment utilise est libere.
struct PeerSlot {
  bool used;
  MacAddr mac;
  uint32_t lastUse;
};
static PeerSlot peers[19];

static bool ensurePeer(const MacAddr& mac) {
  if (esp_now_is_peer_exist(mac.b)) {
    for (auto& p : peers)
      if (p.used && p.mac == mac) p.lastUse = millis();
    return true;
  }
  esp_now_peer_info_t info = {};
  memcpy(info.peer_addr, mac.b, 6);
  info.channel = 0;  // canal courant
  info.ifidx = WIFI_IF_STA;
  info.encrypt = false;  // authentification HMAC dans la trame (src/core)
  esp_err_t err = esp_now_add_peer(&info);
  if (err == ESP_ERR_ESPNOW_FULL && !mac.isBroadcast()) {
    PeerSlot* oldest = nullptr;
    for (auto& p : peers)
      if (p.used && (!oldest || (int32_t)(p.lastUse - oldest->lastUse) < 0)) oldest = &p;
    if (oldest) {
      esp_now_del_peer(oldest->mac.b);
      oldest->used = false;
      err = esp_now_add_peer(&info);
    }
  }
  if (err != ESP_OK) return false;
  if (!mac.isBroadcast()) {
    for (auto& p : peers) {
      if (!p.used) {
        p = {true, mac, millis()};
        break;
      }
    }
  }
  return true;
}

class EspTransport : public ITransport {
 public:
  bool send(const MacAddr& dst, const uint8_t* data, size_t len) override {
    if (!radioOn || !ensurePeer(dst)) return false;
    return esp_now_send(dst.b, data, len) == ESP_OK;
  }
};
static EspTransport transport;

#if ESP_ARDUINO_VERSION_MAJOR >= 3
static void onReceive(const esp_now_recv_info_t* info, const uint8_t* data, int len) {
  const uint8_t* mac = info->src_addr;
#else
static void onReceive(const uint8_t* mac, const uint8_t* data, int len) {
#endif
  // Tache Wi-Fi : copie seulement ; le traitement se fait dans la boucle.
  if (!rxQueue || len <= 0 || len > (int)kMeshMaxFrame) return;
  RxFrame frame;
  memcpy(frame.src, mac, 6);
  frame.len = (uint8_t)len;
  memcpy(frame.data, data, len);
  xQueueSend(rxQueue, &frame, 0);  // file pleine : trame perdue, renvoyee par le protocole
}

static bool parseKey(const char* hex, uint8_t out[kMeshKeyLen]) {
  if (strlen(hex) != kMeshKeyLen * 2) return false;
  for (size_t i = 0; i < kMeshKeyLen; i++) {
    char byte[3] = {hex[i * 2], hex[i * 2 + 1], 0};
    char* end = nullptr;
    out[i] = (uint8_t)strtoul(byte, &end, 16);
    if (*end) return false;
  }
  uint8_t acc = 0;
  for (size_t i = 0; i < kMeshKeyLen; i++) acc |= out[i];
  return acc != 0;
}

static uint32_t nonZeroRandom() {
  uint32_t v = 0;
  while (v == 0) v = esp_random();
  return v;
}

static uint8_t radioChannel() {
  uint8_t primary = 1;
  wifi_second_chan_t second;
  if (esp_wifi_get_channel(&primary, &second) != ESP_OK) return currentChannel;
  return primary;
}

#if NODE_ROLE_MASTER
static MasterCore* masterCore = nullptr;
static volatile bool cloudIsOnline = false;
static portMUX_TYPE timeMux = portMUX_INITIALIZER_UNLOCKED;
static uint32_t pendingServerTime = 0;
#else
static SlaveCore* slaveCore = nullptr;
static uint32_t lastHopMs = 0;
static uint8_t savedChannel = 0;
#endif

// Commandes de la page locale d'un SLAVE (sur le MASTER : MasterCore).
struct LocalCommand {
  bool used;
  uint8_t id[kCommandIdLen];
  CmdResult result;
  uint8_t detail;
};
#if !NODE_ROLE_MASTER
static LocalCommand localCommands[8] = {};
static uint8_t localNext = 0;
static LocalCommand* localAsync = nullptr;
#endif

Guard::Guard() { if (mutex) xSemaphoreTake(mutex, portMAX_DELAY); }
Guard::~Guard() { if (mutex) xSemaphoreGive(mutex); }

bool radioEnabled() { return radioOn; }
const MacAddr& self() { return selfMac; }
uint8_t channel() { return currentChannel; }
RecordRing& journal() { return ring; }
CompactReading ownLive() { return lastLive; }

#if NODE_ROLE_MASTER
MasterCore& master() { return *masterCore; }
void setCloudOnline(bool online) { cloudIsOnline = online; }
bool cloudOnline() { return cloudIsOnline; }
void setServerTime(uint32_t epoch) {
  portENTER_CRITICAL(&timeMux);
  pendingServerTime = epoch;
  portEXIT_CRITICAL(&timeMux);
}
#else
SlaveCore& slave() { return *slaveCore; }
#endif

void begin() {
  mutex = xSemaphoreCreateMutex();
  rxQueue = xQueueCreate(RX_QUEUE_LEN, sizeof(RxFrame));
  WiFi.macAddress(selfMac.b);  // identifiant materiel = MAC station

  if (storage.open(RecordRing::fileSize(JOURNAL_CAPACITY, kCompactReadingLen)) &&
      ring.begin(&storage, JOURNAL_CAPACITY, kCompactReadingLen, nonZeroRandom())) {
    Serial.printf("Journal: %lu mesures, %lu a transmettre, %lu perdues (capacite %lu)\n",
                  (unsigned long)ring.count(), (unsigned long)ring.pending(), (unsigned long)ring.lost(),
                  (unsigned long)JOURNAL_CAPACITY);
  }

  const bool keyOk = parseKey(MESH_KEY_HEX, meshKey);
  if (!keyOk) {
    memset(meshKey, 0, sizeof(meshKey));
    Serial.println("Mesh: MESH_KEY_HEX absente ou invalide (64 hex) : liaison MASTER/SLAVE desactivee.");
  }
  const uint32_t bootId = nonZeroRandom();
#if NODE_ROLE_MASTER
  masterCore = new MasterCore(meshKey, selfMac, bootId, transport, espClock, Commands::incubator, ring);
#else
  slaveCore = new SlaveCore(meshKey, selfMac, bootId, FW_VERSION, transport, espClock, Commands::incubator, ring,
                            Commands::incubator);
  MacAddr pinned;
  if (MESH_MASTER_MAC[0] && MacAddr::fromHex(MESH_MASTER_MAC, pinned)) slaveCore->setPinnedMaster(pinned);
  Preferences prefs;
  if (prefs.begin("mesh", true)) {
    savedChannel = prefs.getUChar("ch", 0);
    prefs.end();
  }
  if (savedChannel >= 1 && savedChannel <= 13) {
    esp_wifi_set_channel(savedChannel, WIFI_SECOND_CHAN_NONE);  // dernier canal du MASTER
  }
#endif
  lastLive = Commands::incubator.reading();
  if (!keyOk) return;

  if (esp_now_init() != ESP_OK) {
    Serial.println("Mesh: initialisation ESP-NOW impossible");
    return;
  }
  esp_now_register_recv_cb(onReceive);
  radioOn = true;
  ensurePeer(MacAddr::broadcast());
  char hex[13];
  selfMac.toHex(hex);
  Serial.printf("Mesh: %s %s pret (canal %u)\n", NODE_ROLE_NAME, hex, radioChannel());
}

static void appendJournal() {
  if (!ring.ready()) return;
  uint8_t raw[kCompactReadingLen];
  encodeReading(lastLive, raw);
  if (!ring.append(raw)) Serial.println("Journal: ecriture flash echouee");
}

#if !NODE_ROLE_MASTER
static void manageChannel(uint32_t now) {
  // Canal du MASTER memorise pour le retrouver vite au prochain demarrage.
  if (slaveCore->masterReachable()) {
    const uint8_t ch = slaveCore->channel();
    if (ch >= 1 && ch <= 13 && ch != savedChannel) {
      savedChannel = ch;
      Preferences prefs;
      if (prefs.begin("mesh", false)) {
        prefs.putUChar("ch", ch);
        prefs.end();
      }
    }
    return;
  }
  // MASTER introuvable : balayage des canaux, sauf si un telephone est connecte
  // au point d'acces local (changer de canal le deconnecterait).
  if (!radioOn || WiFi.softAPgetStationNum() > 0 || now - lastHopMs < CHANNEL_HOP_MS) return;
  lastHopMs = now;
  const uint8_t next = currentChannel >= 13 ? 1 : currentChannel + 1;
  esp_wifi_set_channel(next, WIFI_SECOND_CHAN_NONE);
}
#endif

void update() {
  const uint32_t now = millis();
  {
    Guard guard;
    if (now - lastLiveMs >= 1000 || lastLiveMs == 0) {
      lastLive = Commands::incubator.reading();
      lastLiveMs = now;
    }
    // Une mesure par minute dans le journal flash, avec ou sans reseau.
    if (now - lastJournalMs >= JOURNAL_PERIOD_MS) {
      lastJournalMs = now;
      appendJournal();
    }

    RxFrame frame;
    for (size_t i = 0; i < RX_QUEUE_LEN && rxQueue && xQueueReceive(rxQueue, &frame, 0) == pdTRUE; i++) {
      MacAddr src;
      memcpy(src.b, frame.src, 6);
      // L'API ESP-NOW ne donne pas l'adresse de destination : seules les
      // balises sont diffusees. L'etiquette HMAC lie la destination, donc une
      // trame detournee de son destinataire echoue a la verification.
      const MacAddr dst = (frame.len > 2 && frame.data[2] == (uint8_t)MsgType::Beacon) ? MacAddr::broadcast() : selfMac;
#if NODE_ROLE_MASTER
      masterCore->onFrame(src, dst, frame.data, frame.len);
#else
      slaveCore->onFrame(src, dst, frame.data, frame.len);
#endif
    }

    currentChannel = radioChannel();
#if NODE_ROLE_MASTER
    uint32_t serverTime = 0;
    portENTER_CRITICAL(&timeMux);
    serverTime = pendingServerTime;
    pendingServerTime = 0;
    portEXIT_CRITICAL(&timeMux);
    if (serverTime) {
      const uint32_t local = Sensors::nowEpoch();
      const uint32_t diff = local > serverTime ? local - serverTime : serverTime - local;
      if (!Sensors::timeValid || diff > 2) {
        Sensors::setEpoch(serverTime);
        Serial.printf("Heure: synchronisee sur le serveur (ecart %lu s)\n", (unsigned long)diff);
      }
    }
    masterCore->setChannel(currentChannel);
    masterCore->setCloudOnline(cloudIsOnline);
    masterCore->tick();
#else
    if (localAsync) {
      uint8_t detail = CD_NONE;
      const CmdResult result = Commands::incubator.poll(detail);
      if (result != CmdResult::Executing) {
        localAsync->result = result;
        localAsync->detail = detail;
        localAsync = nullptr;
      }
    }
    slaveCore->tick();
#endif
  }
#if !NODE_ROLE_MASTER
  manageChannel(now);
#endif
}

static void randomUuid(uint8_t id[kCommandIdLen]) {
  for (size_t i = 0; i < kCommandIdLen; i += 4) {
    const uint32_t r = esp_random();
    memcpy(id + i, &r, 4);
  }
  id[6] = (id[6] & 0x0F) | 0x40;  // version 4
  id[8] = (id[8] & 0x3F) | 0x80;  // variante RFC 4122
}

bool localCommand(const char* targetHex, const char* actuatorName, const char* action, char idOut[37],
                  const char*& error) {
  const Actuator actuator = actuatorFromName(actuatorName);
  if (actuator == Actuator::Unknown) {
    error = "Commande inconnue";
    return false;
  }
  if (!action || !action[0] || strlen(action) > kMaxActionLen) {
    error = "Valeur invalide";
    return false;
  }
  MacAddr target = selfMac;
  if (targetHex && targetHex[0] && !MacAddr::fromHex(targetHex, target)) {
    error = "Module invalide";
    return false;
  }
  uint8_t id[kCommandIdLen];
  randomUuid(id);
  Guard guard;
#if NODE_ROLE_MASTER
  // Meme chemin que les commandes du serveur : retransmission, etats, dedoublonnage.
  if (masterCore->submit(id, target, actuator, action, false) == MasterCore::Submit::Full) {
    error = "Trop de commandes en cours";
    return false;
  }
#else
  if (target != selfMac) {
    error = "Un SLAVE ne pilote que sa propre couveuse";
    return false;
  }
  LocalCommand& slot = localCommands[localNext];
  if (&slot == localAsync) {
    error = "Commande precedente en cours";
    return false;
  }
  localNext = (localNext + 1) % (sizeof(localCommands) / sizeof(localCommands[0]));
  slot = {true, {}, CmdResult::None, CD_NONE};
  memcpy(slot.id, id, kCommandIdLen);
  slot.result = Commands::incubator.execute(actuator, action, slot.detail);
  if (slot.result == CmdResult::Executing) localAsync = &slot;
#endif
  bytesToUuid(id, idOut);
  return true;
}

bool localCommandStatus(const char* idText, CmdResult& status, uint8_t& detail) {
  uint8_t id[kCommandIdLen];
  if (!uuidToBytes(idText, id)) return false;
  Guard guard;
#if NODE_ROLE_MASTER
  return masterCore->commandStatus(id, status, detail);
#else
  for (const auto& c : localCommands) {
    if (c.used && memcmp(c.id, id, kCommandIdLen) == 0) {
      status = c.result;
      detail = c.detail;
      return true;
    }
  }
  return false;
#endif
}

size_t statusJson(char* out, size_t size) {
  Guard guard;
  char hex[13];
  selfMac.toHex(hex);
  size_t n = 0;
  auto put = [&](const char* fmt, auto... args) {
    if (n >= size) return;
    const int w = snprintf(out + n, size - n, fmt, args...);
    n = (w < 0) ? size : n + (size_t)w;
  };
  put("{\"role\":\"%s\",\"hw\":\"%s\",\"fw\":\"%s\",\"radio\":%s,\"channel\":%u,", NODE_ROLE_NAME, hex, FW_VERSION,
      radioOn ? "true" : "false", currentChannel);
  put("\"journal\":{\"count\":%lu,\"pending\":%lu,\"lost\":%lu},", (unsigned long)ring.count(),
      (unsigned long)ring.pending(), (unsigned long)ring.lost());
  char fields[720];
  readingFields(lastLive, fields, sizeof(fields));
  put("\"live\":{%s},", fields);
#if NODE_ROLE_MASTER
  put("\"cloud\":%s,\"nodes\":[", cloudIsOnline ? "true" : "false");
  bool first = true;
  for (size_t i = 0; i < masterCore->nodeCapacity(); i++) {
    const MasterCore::Node& node = masterCore->node(i);
    if (!node.used) continue;
    node.mac.toHex(hex);
    const bool online = masterCore->nodeOnline(i);
    put("%s{\"hw\":\"%s\",\"online\":%s,\"last_seen_s\":%lu,\"pending\":%lu", first ? "" : ",", hex,
        online ? "true" : "false", (unsigned long)(masterCore->nodeAgeMs(i) / 1000),
        (unsigned long)(node.hasLive ? node.live.headSeq - node.live.ackedSeq : 0));
    if (node.hasLive && readingFields(node.live.reading, fields, sizeof(fields))) {
      put(",\"fw\":\"%s\",\"live\":{%s}", node.live.fw, fields);
    }
    put("}");
    first = false;
  }
  put("]}");
#else
  char masterHex[13] = "";
  if (slaveCore->hasMaster()) slaveCore->master().toHex(masterHex);
  put("\"master\":\"%s\",\"master_reachable\":%s,\"cloud\":%s}", masterHex,
      slaveCore->masterReachable() ? "true" : "false", slaveCore->cloudOnline() ? "true" : "false");
#endif
  return n < size ? n : 0;
}

}  // namespace MeshLink
