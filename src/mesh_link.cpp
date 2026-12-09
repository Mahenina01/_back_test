#include "mesh_link.h"

#include <LittleFS.h>
#include <esp_mac.h>
#include <Preferences.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_random.h>
#include <esp_wifi.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/semphr.h>

#include "alarms.h"
#include "commands.h"
#include "core/sha256.h"
#include "core/sync_json.h"
#include "config.h"
#include "identity.h"
#include "net.h"
#include "sensors.h"

#if __has_include("secrets.h")
#include "secrets.h"
#endif
// Cle reseau ESP-NOW : 64 caracteres hexadecimaux, propre a CHAQUE installation
// (toutes les couveuses d'un meme proprietaire). Sans cle, la radio reste
// coupee : la couveuse fonctionne seule et aucun module etranger ne peut s'y
// connecter. Elle peut aussi etre saisie sur le portail de secours (NVS).
#ifndef MESH_KEY_HEX
#define MESH_KEY_HEX ""
#endif

namespace MeshLink {
using namespace core;

static constexpr uint32_t JOURNAL_CAPACITY = 2400;  // 40 h a une mesure par minute
static constexpr uint32_t JOURNAL_PERIOD_MS = 60000;
static constexpr const char* JOURNAL_PATH = "/journal.bin";
static constexpr uint32_t CHANNEL_HOP_MS = 2500;    // > periode des balises (2 s)
static constexpr size_t RX_QUEUE_LEN = 16;
static constexpr const char* ORG_NS = "meshorg";    // organisation MASTER/SLAVE
static constexpr uint32_t ROLE_RESTART_MS = 1500;   // laisse partir l'accuse avant le redemarrage

// ---------------------------------------------------------------- Stockage
// Journal decoupe en segments de 4000 octets (un bloc LittleFS chacun) : une
// ecriture ne recopie qu'un bloc. Un fichier unique de ~77 Ko obligeait LittleFS
// a recopier toute la fin du fichier a chaque ecriture, ce qui depassait la
// partition de 128 Ko ("No more free space") et usait la flash.
class LfsStorage : public Storage {
 public:
  static constexpr uint32_t kSegment = 4000;

  bool open(size_t size) {
    if (!LittleFS.begin(true)) {
      Serial.println("Journal: LittleFS indisponible, mesures non conservees hors ligne");
      return false;
    }
    size_ = size;
    segments_ = (size + kSegment - 1) / kSegment;
    if (!layoutOk()) {
      // Ancien format (fichier unique) ou taille differente : on repart a neuf.
      // Si le systeme de fichiers est trop fragmente pour cela, il est reformate
      // (il ne contient que ce journal).
      if (!recreate()) {
        Serial.println("Journal: reformatage de la partition de stockage...");
        LittleFS.end();
        if (!LittleFS.format() || !LittleFS.begin(false) || !recreate()) {
          Serial.println("Journal: espace flash insuffisant, mesures non conservees hors ligne");
          return false;
        }
      }
    }
    return true;
  }
  bool read(uint32_t offset, void* buffer, size_t len) override {
    return access(offset, static_cast<uint8_t*>(buffer), len, false);
  }
  bool write(uint32_t offset, const void* buffer, size_t len) override {
    return access(offset, const_cast<uint8_t*>(static_cast<const uint8_t*>(buffer)), len, true);
  }
  bool flush() override {
    if (file_) file_.flush();
    return true;
  }

 private:
  static void segmentPath(uint32_t index, char* out, size_t size) { snprintf(out, size, "/j%02lu", (unsigned long)index); }
  uint32_t segmentSize(uint32_t index) const {
    return index + 1 < segments_ ? kSegment : (uint32_t)(size_ - (size_t)index * kSegment);
  }

  bool layoutOk() {
    char path[8];
    for (uint32_t i = 0; i < segments_; i++) {
      segmentPath(i, path, sizeof(path));
      if (!LittleFS.exists(path)) return false;
      File f = LittleFS.open(path, "r");
      const size_t current = f ? f.size() : 0;
      f.close();
      if (current != segmentSize(i)) return false;
    }
    return !LittleFS.exists(JOURNAL_PATH);
  }

  bool recreate() {
    closeCurrent();
    LittleFS.remove(JOURNAL_PATH);  // ancien journal en un seul fichier
    char path[8];
    for (uint32_t i = 0; i < 100; i++) {
      segmentPath(i, path, sizeof(path));
      if (LittleFS.exists(path)) LittleFS.remove(path);
    }
    uint8_t blank[256];
    memset(blank, 0xFF, sizeof(blank));
    for (uint32_t i = 0; i < segments_; i++) {
      segmentPath(i, path, sizeof(path));
      File created = LittleFS.open(path, "w");
      if (!created) return false;
      const uint32_t total = segmentSize(i);
      for (uint32_t written = 0; written < total;) {
        const uint32_t n = (total - written) < sizeof(blank) ? (total - written) : sizeof(blank);
        if (created.write(blank, n) != n) {
          created.close();
          return false;
        }
        written += n;
      }
      created.close();
    }
    return true;
  }

  void closeCurrent() {
    if (file_) file_.close();
    current_ = UINT32_MAX;
  }

  // Lecture/ecriture pouvant chevaucher deux segments.
  bool access(uint32_t offset, uint8_t* data, size_t len, bool writing) {
    if ((size_t)offset + len > size_) return false;
    while (len) {
      const uint32_t index = offset / kSegment;
      const uint32_t within = offset % kSegment;
      const size_t n = len < kSegment - within ? len : kSegment - within;
      if (index != current_) {
        closeCurrent();
        char path[8];
        segmentPath(index, path, sizeof(path));
        file_ = LittleFS.open(path, "r+");
        if (!file_) return false;
        current_ = index;
      }
      if (!file_.seek(within)) return false;
      const size_t done = writing ? file_.write(data, n) : file_.read(data, n);
      if (done != n) return false;
      offset += n;
      data += n;
      len -= n;
    }
    return true;
  }

  size_t size_ = 0;
  uint32_t segments_ = 0;
  uint32_t current_ = UINT32_MAX;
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

static char nvsKeyHex[65] = "";
static bool keyFromNvs = false;
static bool keyOk = false;

static bool isHex(const char* s, size_t len) {
  if (strlen(s) != len) return false;
  for (size_t i = 0; i < len; i++)
    if (!isxdigit((unsigned char)s[i])) return false;
  return true;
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

// Un seul des deux coeurs existe, selon le role choisi localement.
static MasterCore* masterCore = nullptr;
static SlaveCore* slaveCore = nullptr;
static volatile bool cloudIsOnline = false;
static portMUX_TYPE timeMux = portMUX_INITIALIZER_UNLOCKED;
static uint32_t pendingServerTime = 0;
static uint32_t lastHopMs = 0;
static uint8_t savedChannel = 0;

// Commandes de la page locale d'un SLAVE (sur le MASTER : MasterCore).
struct LocalCommand {
  bool used;
  uint8_t id[kCommandIdLen];
  CmdResult result;
  uint8_t detail;
};
static LocalCommand localCommands[8] = {};
static uint8_t localNext = 0;
static LocalCommand* localAsync = nullptr;

// ------------------------------------------------ Organisation persistante
// Cote SLAVE : son MASTER (adresse interne + identifiant + nom).
// Cote MASTER : la liste de ses SLAVES. Ecrit sous Guard (boucle principale).
class NvsMeshConfig : public IMeshConfig {
 public:
  bool saveAssignment(const MacAddr& master, const uint8_t masterId[kIncubatorIdLen],
                      const char* masterName) override {
    Preferences pr;
    if (!pr.begin(ORG_NS, false)) return false;
    bool ok = pr.putBytes("mmac", master.b, 6) == 6;
    ok &= pr.putBytes("mid", masterId, kIncubatorIdLen) == kIncubatorIdLen;
    ok &= pr.putString("mname", masterName ? masterName : "") == strlen(masterName ? masterName : "");
    pr.end();
    return ok;
  }
  bool clearAssignment() override {
    Preferences pr;
    if (!pr.begin(ORG_NS, false)) return false;
    pr.remove("mmac");
    pr.remove("mid");
    pr.remove("mname");
    pr.end();
    return true;
  }
  bool becomeMaster() override {
    // Demande par le MASTER actuel (plateforme OFFLINE) : nouveau role au
    // redemarrage ; la couveuse quitte son MASTER.
    if (!Identity::setRole(true) || !clearAssignment()) return false;
    Net::scheduleRestart(ROLE_RESTART_MS);
    return true;
  }
  void identify() override { Alarms::identify(6000); }
  void clearRequestedMaster() override {
    Preferences pr;
    if (!pr.begin(ORG_NS, false)) return;
    pr.remove("want");
    pr.end();
  }
  bool saveMembers(const Member* members, size_t count) override {
    Preferences pr;
    if (!pr.begin(ORG_NS, false)) return false;
    bool ok = true;
    if (count) ok = pr.putBytes("members", members, count * sizeof(Member)) == count * sizeof(Member);
    else pr.remove("members");
    pr.end();
    if (!ok) Serial.println("Mesh: liste des SLAVES non enregistree (NVS)");
    return ok;
  }
};
static NvsMeshConfig orgConfig;

static void restoreOrganisation() {
  Preferences pr;
  if (!pr.begin(ORG_NS, true)) return;
  if (masterCore) {
    IMeshConfig::Member members[MasterCore::kMaxNodes];
    const size_t len = pr.getBytesLength("members");
    if (len && len % sizeof(IMeshConfig::Member) == 0 && len <= sizeof(members)) {
      pr.getBytes("members", members, len);
      size_t restored = 0;
      for (size_t i = 0; i < len / sizeof(IMeshConfig::Member); i++) {
        members[i].name[kMaxNameLen] = '\0';
        if (!validName(members[i].name)) members[i].name[0] = '\0';
        restored += masterCore->restoreMember(members[i].mac, members[i].id, members[i].name) ? 1 : 0;
      }
      Serial.printf("Mesh: %u SLAVE(s) associe(s)\n", (unsigned)restored);
    }
  } else if (slaveCore && pr.getBytesLength("mmac") == 6 && pr.getBytesLength("mid") == kIncubatorIdLen) {
    MacAddr master;
    uint8_t masterId[kIncubatorIdLen];
    char masterName[kMaxNameLen + 1] = "";
    pr.getBytes("mmac", master.b, 6);
    pr.getBytes("mid", masterId, kIncubatorIdLen);
    pr.getString("mname", masterName, sizeof(masterName));
    if (!validName(masterName)) masterName[0] = '\0';
    slaveCore->restoreAssignment(master, masterId, masterName);
    char idText[37];
    bytesToUuid(masterId, idText);
    Serial.printf("Mesh: SLAVE de %s (%s)\n", masterName, idText);
  } else if (slaveCore && pr.getBytesLength("want") == kIncubatorIdLen) {
    // Installe par l'assistant : attend que le MASTER choisi l'associe.
    uint8_t wanted[kIncubatorIdLen];
    pr.getBytes("want", wanted, kIncubatorIdLen);
    slaveCore->setRequestedMaster(wanted);
    char idText[37];
    bytesToUuid(wanted, idText);
    Serial.printf("Mesh: SLAVE libre, en attente du MASTER %s\n", idText);
  }
  pr.end();
}

Guard::Guard() { if (mutex) xSemaphoreTake(mutex, portMAX_DELAY); }
Guard::~Guard() { if (mutex) xSemaphoreGive(mutex); }

bool radioEnabled() { return radioOn; }
bool keyConfigured() { return keyOk; }
const MacAddr& self() { return selfMac; }
uint8_t channel() { return currentChannel; }
RecordRing& journal() { return ring; }
CompactReading ownLive() { return lastLive; }

MasterCore& master() { return *masterCore; }
void setCloudOnline(bool online) { cloudIsOnline = online; }
bool cloudOnline() { return cloudIsOnline; }
void setServerTime(uint32_t epoch) {
  portENTER_CRITICAL(&timeMux);
  pendingServerTime = epoch;
  portEXIT_CRITICAL(&timeMux);
}

static core::Identity ownIdentity() {
  core::Identity identity;
  memcpy(identity.id, Identity::id(), kIncubatorIdLen);
  strlcpy(identity.name, Identity::name(), sizeof(identity.name));
  strlcpy(identity.fw, FW_VERSION, sizeof(identity.fw));
  return identity;
}

void refreshIdentity() {
  Guard guard;
  if (masterCore) masterCore->setIdentity(ownIdentity());
  if (slaveCore) slaveCore->setIdentity(ownIdentity());
}

void begin() {
  mutex = xSemaphoreCreateMutex();
  rxQueue = xQueueCreate(RX_QUEUE_LEN, sizeof(RxFrame));
  // Adresse interne d'acheminement ESP-NOW (jamais affichee comme identifiant),
  // lue dans l'eFuse : WiFi.macAddress() peut renvoyer 00:00... si l'interface
  // n'est pas encore demarree, ce qui faussait l'authentification des trames.
  esp_read_mac(selfMac.b, ESP_MAC_WIFI_STA);

  if (storage.open(RecordRing::fileSize(JOURNAL_CAPACITY, kCompactReadingLen)) &&
      ring.begin(&storage, JOURNAL_CAPACITY, kCompactReadingLen, nonZeroRandom())) {
    Serial.printf("Journal: %lu mesures, %lu a transmettre, %lu perdues (capacite %lu)\n",
                  (unsigned long)ring.count(), (unsigned long)ring.pending(), (unsigned long)ring.lost(),
                  (unsigned long)JOURNAL_CAPACITY);
  } else {
    Serial.println("Journal: ouverture impossible, mesures non conservees hors ligne");
  }

  // Cle du portail de secours (NVS) prioritaire sur celle du firmware.
  Preferences cfg;
  if (cfg.begin("meshcfg", true)) {
    cfg.getString("key", nvsKeyHex, sizeof(nvsKeyHex));
    cfg.end();
  }
  const char* keyHex = nvsKeyHex[0] ? nvsKeyHex : MESH_KEY_HEX;
  keyFromNvs = nvsKeyHex[0] != 0;
  keyOk = parseKey(keyHex, meshKey);
  if (!keyOk) {
    memset(meshKey, 0, sizeof(meshKey));
    Serial.println("Mesh: cle reseau absente ou invalide (64 hex) : liaison MASTER/SLAVE desactivee.");
  }
  const uint32_t bootId = nonZeroRandom();
  if (Identity::isMaster()) {
    masterCore = new MasterCore(meshKey, selfMac, bootId, transport, espClock, Commands::incubator, ring);
    masterCore->setIdentity(ownIdentity());
    masterCore->setConfig(&orgConfig);
  } else {
    slaveCore = new SlaveCore(meshKey, selfMac, bootId, FW_VERSION, transport, espClock, Commands::incubator, ring,
                              Commands::incubator);
    slaveCore->setIdentity(ownIdentity());
    slaveCore->setConfig(&orgConfig);
    Preferences prefs;
    if (prefs.begin("mesh", true)) {
      savedChannel = prefs.getUChar("ch", 0);
      prefs.end();
    }
    if (savedChannel >= 1 && savedChannel <= 13) {
      esp_wifi_set_channel(savedChannel, WIFI_SECOND_CHAN_NONE);  // dernier canal du MASTER
    }
  }
  restoreOrganisation();
  lastLive = Commands::incubator.reading();
  if (!keyOk) return;
  if (!Identity::configured()) {
    Serial.println("Mesh: couveuse a configurer (assistant de l'application) : liaison inactive.");
    return;
  }

  if (esp_now_init() != ESP_OK) {
    Serial.println("Mesh: initialisation ESP-NOW impossible");
    return;
  }
  esp_now_register_recv_cb(onReceive);
  radioOn = true;
  ensurePeer(MacAddr::broadcast());
  Serial.printf("Mesh: %s pret (canal %u)\n", Identity::roleName(), radioChannel());
}

static void appendJournal() {
  if (!ring.ready()) return;
  uint8_t raw[kCompactReadingLen];
  encodeReading(lastLive, raw);
  if (!ring.append(raw)) Serial.println("Journal: ecriture flash echouee");
}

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
  // Non associee mais calee sur un MASTER de l'installation : elle reste
  // detectable sur ce canal.
  if (slaveCore->anchored()) return;
  // MASTER introuvable : balayage des canaux, sauf si un telephone est connecte
  // au point d'acces local (changer de canal le deconnecterait).
  if (!radioOn || WiFi.softAPgetStationNum() > 0 || Net::onlineTrying() || now - lastHopMs < CHANNEL_HOP_MS) return;
  lastHopMs = now;
  const uint8_t next = currentChannel >= 13 ? 1 : currentChannel + 1;
  esp_wifi_set_channel(next, WIFI_SECOND_CHAN_NONE);
}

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
      // balises et les annonces sont diffusees. L'etiquette HMAC lie la
      // destination, donc une trame detournee echoue a la verification.
      const uint8_t type = frame.len > 2 ? frame.data[2] : 0;
      const bool broadcast = type == (uint8_t)MsgType::Beacon || type == (uint8_t)MsgType::Announce;
      const MacAddr dst = broadcast ? MacAddr::broadcast() : selfMac;
      if (masterCore) masterCore->onFrame(src, dst, frame.data, frame.len);
      else slaveCore->onFrame(src, dst, frame.data, frame.len);
    }

    currentChannel = radioChannel();
    if (masterCore) {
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
      masterCore->tick();  // aussi sans radio : commandes locales
    } else {
      if (localAsync) {
        uint8_t detail = CD_NONE;
        const CmdResult result = Commands::incubator.poll(detail);
        if (result != CmdResult::Executing) {
          localAsync->result = result;
          localAsync->detail = detail;
          localAsync = nullptr;
        }
      }
      slaveCore->setRadioChannel(currentChannel);
      slaveCore->tick();
    }
  }
  if (slaveCore) manageChannel(now);
}

static void randomUuid(uint8_t id[kCommandIdLen]) {
  for (size_t i = 0; i < kCommandIdLen; i += 4) {
    const uint32_t r = esp_random();
    memcpy(id + i, &r, 4);
  }
  id[6] = (id[6] & 0x0F) | 0x40;  // version 4
  id[8] = (id[8] & 0x3F) | 0x80;  // variante RFC 4122
}

// Couveuse visee : CLOUD_INCUBATOR_ID (UUID) ou, pour les anciens clients,
// adresse interne en hexadecimal.
static bool resolveTarget(const char* target, MacAddr& out, const char*& error) {
  out = selfMac;
  if (!target || !target[0]) return true;
  uint8_t id[kIncubatorIdLen];
  if (strlen(target) == 36 && uuidToBytes(target, id)) {
    if (idEqual(id, Identity::id())) return true;
    if (masterCore && masterCore->findById(id, out)) return true;
    error = masterCore ? "Couveuse non associee a ce MASTER" : "Un SLAVE ne pilote que sa propre couveuse";
    return false;
  }
  if (!MacAddr::fromHex(target, out)) {
    error = "Couveuse invalide";
    return false;
  }
  return true;
}

bool localCommand(const char* target, const char* actuatorName, const char* action, char idOut[37],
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
  uint8_t id[kCommandIdLen];
  randomUuid(id);
  Guard guard;
  MacAddr mac;
  if (!resolveTarget(target, mac, error)) return false;
  if (masterCore) {
    // Meme chemin que les commandes du serveur : retransmission, etats, dedoublonnage.
    if (masterCore->submit(id, mac, actuator, action, false) == MasterCore::Submit::Full) {
      error = "Trop de commandes en cours";
      return false;
    }
  } else {
    if (mac != selfMac) {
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
  }
  bytesToUuid(id, idOut);
  return true;
}

bool localCommandStatus(const char* idText, CmdResult& status, uint8_t& detail) {
  uint8_t id[kCommandIdLen];
  if (!uuidToBytes(idText, id)) return false;
  Guard guard;
  if (masterCore) return masterCore->commandStatus(id, status, detail);
  for (const auto& c : localCommands) {
    if (c.used && memcmp(c.id, id, kCommandIdLen) == 0) {
      status = c.result;
      detail = c.detail;
      return true;
    }
  }
  return false;
}

// Ecriture bornee : n == size signale un debordement.
struct Out {
  char* out;
  size_t size;
  size_t n = 0;
  template <typename... Args>
  void put(const char* fmt, Args... args) {
    if (n >= size) return;
    const int w = snprintf(out + n, size - n, fmt, args...);
    n = (w < 0) ? size : n + (size_t)w;
  }
  size_t done() const { return n < size ? n : 0; }
};

size_t statusJson(char* out, size_t size) {
  Guard guard;
  Out o{out, size};
  char hex[13], uuid[37];
  selfMac.toHex(hex);
  o.put("{\"role\":\"%s\",\"number\":\"%s\",\"id\":\"%s\",\"name\":\"%s\",\"hw\":\"%s\",\"fw\":\"%s\",\"radio\":%s,\"channel\":%u,",
        Identity::roleName(), Identity::number(), Identity::idText(), Identity::name(), hex, FW_VERSION, radioOn ? "true" : "false",
        currentChannel);
  o.put("\"journal\":{\"count\":%lu,\"pending\":%lu,\"lost\":%lu},", (unsigned long)ring.count(),
        (unsigned long)ring.pending(), (unsigned long)ring.lost());
  char fields[720];
  readingFields(lastLive, fields, sizeof(fields));
  o.put("\"live\":{%s},", fields);
  if (masterCore) {
    o.put("\"cloud\":%s,\"nodes\":[", cloudIsOnline ? "true" : "false");
    bool first = true;
    for (size_t i = 0; i < masterCore->nodeCapacity(); i++) {
      const MasterCore::Node& node = masterCore->node(i);
      if (!node.used) continue;
      node.mac.toHex(hex);
      bytesToUuid(node.id, uuid);
      const bool online = masterCore->nodeOnline(i);
      o.put("%s{\"id\":\"%s\",\"name\":\"%s\",\"hw\":\"%s\",\"online\":%s,\"last_seen_s\":%lu,\"pending\":%lu",
            first ? "" : ",", uuid, node.name, hex, online ? "true" : "false",
            (unsigned long)(node.lastSeenMs ? masterCore->nodeAgeMs(i) / 1000 : 0),
            (unsigned long)(node.hasLive ? node.live.headSeq - node.live.ackedSeq : 0));
      if (node.hasLive && readingFields(node.live.reading, fields, sizeof(fields))) {
        o.put(",\"fw\":\"%s\",\"live\":{%s}", node.live.fw, fields);
      }
      o.put("}");
      first = false;
    }
    o.put("]}");
  } else {
    bytesToUuid(slaveCore->masterId(), uuid);
    o.put("\"assigned\":%s,\"master_id\":\"%s\",\"master_name\":\"%s\",\"master_reachable\":%s,\"cloud\":%s}",
          slaveCore->assigned() ? "true" : "false", slaveCore->assigned() ? uuid : "", slaveCore->masterName(),
          slaveCore->masterReachable() ? "true" : "false", slaveCore->cloudOnline() ? "true" : "false");
  }
  return o.done();
}

size_t modulesJson(char* out, size_t size) {
  Guard guard;
  Out o{out, size};
  char uuid[37], other[37];
  o.put("{\"role\":\"%s\",\"self\":{\"number\":\"%s\",\"id\":\"%s\",\"name\":\"%s\",\"fw\":\"%s\"},\"radio\":%s,\"key\":%s,",
        Identity::roleName(), Identity::number(), Identity::idText(), Identity::name(), FW_VERSION, radioOn ? "true" : "false",
        keyOk ? "true" : "false");
  if (!masterCore) {
    bytesToUuid(slaveCore->masterId(), uuid);
    // MASTER choisi dans l'assistant, en attente d'association (vide sinon).
    const bool waiting = !slaveCore->assigned() && !idIsZero(slaveCore->requestedMaster());
    bytesToUuid(slaveCore->requestedMaster(), other);
    o.put("\"assigned\":%s,\"master\":{\"id\":\"%s\",\"name\":\"%s\",\"reachable\":%s},\"requested\":\"%s\"}",
          slaveCore->assigned() ? "true" : "false", slaveCore->assigned() ? uuid : "", slaveCore->masterName(),
          slaveCore->masterReachable() ? "true" : "false", waiting ? other : "");
    return o.done();
  }
  MasterCore& m = *masterCore;
  o.put("\"capacity\":%u,\"members\":[", (unsigned)m.nodeCapacity());
  bool first = true;
  for (size_t i = 0; i < m.nodeCapacity(); i++) {
    const MasterCore::Node& node = m.node(i);
    if (!node.used) continue;
    bytesToUuid(node.id, uuid);
    // Present : vu recemment (annonce ou mesure).
    bool present = m.nodeOnline(i);
    const char* fw = node.hasLive ? node.live.fw : "";
    for (size_t k = 0; k < m.seenCapacity(); k++) {
      if (m.seenFresh(k) && m.seen(k).mac == node.mac) {
        present = true;
        if (!fw[0]) fw = m.seen(k).info.fw;
      }
    }
    o.put("%s{\"id\":\"%s\",\"name\":\"%s\",\"online\":%s,\"present\":%s,\"last_seen_s\":%ld,\"fw\":\"%s\",\"conflict\":%s}",
          first ? "" : ",", uuid, node.name, m.nodeOnline(i) ? "true" : "false", present ? "true" : "false",
          node.lastSeenMs ? (long)(m.nodeAgeMs(i) / 1000) : -1L, fw,
          m.idConflict(node.id, node.mac) ? "true" : "false");
    first = false;
  }
  o.put("],\"detected\":[");
  first = true;
  for (size_t i = 0; i < m.seenCapacity(); i++) {
    if (!m.seenFresh(i)) continue;
    const MasterCore::Seen& seen = m.seen(i);
    const AnnouncePayload& info = seen.info;
    bytesToUuid(info.id, uuid);
    bytesToUuid(info.masterId, other);
    bool member = false;
    for (size_t k = 0; k < m.nodeCapacity(); k++) member |= m.node(k).used && m.node(k).mac == seen.mac;
    // Nom du MASTER de cette couveuse, s'il est lui-meme detecte (ou si c'est nous).
    const char* masterName = "";
    if (info.assigned) {
      if (idEqual(info.masterId, Identity::id())) masterName = Identity::name();
      for (size_t k = 0; k < m.seenCapacity() && !masterName[0]; k++) {
        if (m.seenFresh(k) && idEqual(m.seen(k).info.id, info.masterId)) masterName = m.seen(k).info.name;
      }
    }
    // SLAVE installe par l'assistant pour CE MASTER : association en cours.
    const bool requested = info.role == NodeRole::Slave && !info.assigned && idEqual(info.masterId, Identity::id());
    o.put("%s{\"id\":\"%s\",\"name\":\"%s\",\"role\":\"%s\",\"assigned\":%s,\"master_id\":\"%s\",\"master_name\":\"%s\","
          "\"member\":%s,\"members\":%u,\"fw\":\"%s\",\"channel\":%u,\"age_s\":%lu,\"conflict\":%s,\"requested\":%s}",
          first ? "" : ",", uuid, info.name, nodeRoleName(info.role), info.assigned ? "true" : "false",
          info.assigned ? other : "", masterName, member ? "true" : "false", (unsigned)info.members, info.fw,
          (unsigned)info.channel, (unsigned long)((millis() - seen.lastSeenMs) / 1000),
          m.idConflict(info.id, seen.mac) ? "true" : "false", requested ? "true" : "false");
    first = false;
  }
  o.put("]}");
  return o.done();
}

bool organise(const char* idText, const char* opName, uint32_t& requestId, const char*& error) {
  requestId = 0;
  if (!masterCore) {
    error = "Seul un MASTER organise les couveuses";
    return false;
  }
  if (!radioOn) {
    error = "Liaison locale inactive : configurez la cle reseau de l'installation";
    return false;
  }
  uint8_t id[kIncubatorIdLen];
  if (!idText || strlen(idText) != 36 || !uuidToBytes(idText, id)) {
    error = "Identifiant de couveuse invalide";
    return false;
  }
  const AssignOp op = assignOpFromName(opName);
  if (op == AssignOp::None) {
    error = "Operation inconnue";
    return false;
  }
  Guard guard;
  switch (masterCore->requestConfig(id, op, requestId)) {
    case MasterCore::ConfigStart::Started: return true;
    case MasterCore::ConfigStart::Done: return true;
    case MasterCore::ConfigStart::NotFound: error = "Couveuse non detectee sur le reseau local"; break;
    case MasterCore::ConfigStart::Conflict: error = "Identifiant porte par plusieurs couveuses : corrigez le doublon"; break;
    case MasterCore::ConfigStart::IsMaster: error = "Cette couveuse est un MASTER : changez son role sur son interface"; break;
    case MasterCore::ConfigStart::NotMember: error = "Cette couveuse n'est pas associee a ce MASTER"; break;
    case MasterCore::ConfigStart::Full: error = "19 SLAVES au maximum par MASTER"; break;
    case MasterCore::ConfigStart::Busy: error = "Operation deja en cours pour cette couveuse"; break;
  }
  return false;
}

size_t organiseStatusJson(uint32_t requestId, char* out, size_t size) {
  if (!masterCore) return 0;
  Guard guard;
  MasterCore::ConfigState state;
  AssignResult result;
  AssignOp op;
  if (!masterCore->configStatus(requestId, state, result, op)) return 0;
  const char* name = state == MasterCore::ConfigState::Pending ? "pending"
                     : state == MasterCore::ConfigState::Succeeded ? "succeeded" : "failed";
  Out o{out, size};
  o.put("{\"request\":%lu,\"op\":\"%s\",\"state\":\"%s\",\"error\":\"%s\"}", (unsigned long)requestId, assignOpName(op),
        name, state == MasterCore::ConfigState::Failed ? assignResultText(result) : "");
  return o.done();
}

const char* setOwnRole(bool asMaster, const char* requestedMaster) {
  uint8_t wanted[kIncubatorIdLen] = {};
  const bool want = !asMaster && requestedMaster && requestedMaster[0];
  if (want && (strlen(requestedMaster) != 36 || !uuidToBytes(requestedMaster, wanted) || idIsZero(wanted))) {
    return "identifiant du MASTER invalide";
  }
  if (want && idEqual(wanted, Identity::id())) return "une couveuse ne peut pas etre son propre MASTER";
  const bool sameRole = Identity::configured() && asMaster == Identity::isMaster();
  if (sameRole && !want) return nullptr;
  if (sameRole) {
    // SLAVE deja configure : nouveau MASTER choisi. Deja associe a celui-ci : rien a faire.
    Guard guard;
    if (slaveCore && slaveCore->assigned() && idEqual(slaveCore->masterId(), wanted)) return nullptr;
  }
  if (!Identity::setRole(asMaster)) return "stockage NVS indisponible";
  // L'ancienne organisation ne vaut plus : un MASTER retrograde libere ses
  // SLAVES (ils pourront etre associes ailleurs), un SLAVE promu quitte son MASTER.
  Preferences pr;
  if (pr.begin(ORG_NS, false)) {
    pr.clear();
    // MASTER choisi dans l'assistant : il associera cette couveuse des qu'il la verra.
    if (want && pr.putBytes("want", wanted, kIncubatorIdLen) != kIncubatorIdLen) {
      pr.end();
      return "stockage NVS indisponible";
    }
    pr.end();
  }
  Net::scheduleRestart(ROLE_RESTART_MS);
  return nullptr;
}

// ------------------------------------------------------ Portail de secours
void meshConfig(MeshConfigInfo& info) {
  info.keySource = keyOk ? (keyFromNvs ? "portail" : "firmware") : "absente";
  info.fingerprint[0] = 0;
  if (keyOk) {
    // Empreinte courte : permet de comparer les couveuses sans reveler la cle.
    Sha256 sha;
    sha.update(meshKey, sizeof(meshKey));
    uint8_t digest[32];
    sha.finish(digest);
    snprintf(info.fingerprint, sizeof(info.fingerprint), "%02X%02X%02X%02X", digest[0], digest[1], digest[2], digest[3]);
  }
}

bool meshKeyHex(char* out, size_t size) {
  if (!keyOk || size < 2 * kMeshKeyLen + 1) return false;
  for (size_t i = 0; i < kMeshKeyLen; i++) snprintf(out + 2 * i, 3, "%02x", meshKey[i]);
  return true;
}

const char* ensureKey() {
  if (keyOk) return nullptr;
  Preferences cfg;
  if (cfg.begin("meshcfg", true)) {
    const bool stored = cfg.getString("key", "").length() > 0;
    cfg.end();
    if (stored) return nullptr;  // deja enregistree, appliquee au prochain demarrage
  }
  uint8_t key[kMeshKeyLen];
  uint8_t acc = 0;
  do {
    esp_fill_random(key, sizeof(key));
    acc = 0;
    for (uint8_t b : key) acc |= b;
  } while (!acc);
  char hex[2 * kMeshKeyLen + 1];
  for (size_t i = 0; i < kMeshKeyLen; i++) snprintf(hex + 2 * i, 3, "%02X", key[i]);
  return saveMeshKey(hex);
}

const char* saveMeshKey(const char* keyHex) {
  // Chaine vide : supprime la valeur du portail (retour a celle du firmware).
  if (keyHex[0]) {
    uint8_t probe[kMeshKeyLen];
    if (!isHex(keyHex, 64) || !parseKey(keyHex, probe)) return "cle invalide (64 caracteres hexadecimaux, non nulle)";
  }
  Preferences cfg;
  if (!cfg.begin("meshcfg", false)) return "stockage NVS indisponible";
  bool ok = true;
  if (keyHex[0]) ok &= cfg.putString("key", keyHex) > 0;
  else cfg.remove("key");
  cfg.remove("master");  // ancien appairage par adresse MAC : abandonne
  cfg.end();
  return ok ? nullptr : "ecriture NVS incomplete";
}

size_t journalJson(uint32_t afterSeq, size_t maxRecords, char* out, size_t size) {
  Guard guard;
  size_t n = 0;
  auto put = [&](const char* fmt, auto... args) {
    if (n >= size) return;
    const int w = snprintf(out + n, size - n, fmt, args...);
    n = (w < 0) ? size : n + (size_t)w;
  };
  const uint32_t head = ring.headSeq();
  const uint32_t oldest = ring.count() ? ring.oldestSeq() : head + 1;
  put("{\"journal_id\":%lu,\"oldest\":%lu,\"head\":%lu,\"period_s\":%lu,\"records\":[", (unsigned long)ring.journalId(),
      (unsigned long)oldest, (unsigned long)head, (unsigned long)(JOURNAL_PERIOD_MS / 1000));
  uint8_t raw[kCompactReadingLen];
  char fields[720];
  size_t emitted = 0;
  uint32_t last = afterSeq;
  for (uint32_t seq = afterSeq + 1 > oldest ? afterSeq + 1 : oldest; seq <= head && emitted < maxRecords; seq++) {
    if (!ring.readBySeq(seq, raw)) continue;  // emplacement illisible : ignore
    CompactReading reading;
    decodeReading(raw, reading);
    if (!readingFields(reading, fields, sizeof(fields))) continue;
    const size_t before = n;
    put("%s{\"s\":%lu,%s}", emitted ? "," : "", (unsigned long)seq, fields);
    if (n + 32 >= size) {  // plus de place : on s'arrete avant ce record
      n = before;
      break;
    }
    emitted++;
    last = seq;
  }
  put("],\"next\":%lu}", (unsigned long)last);
  return n < size ? n : 0;
}

}  // namespace MeshLink
