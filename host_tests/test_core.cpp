// Tests hote du coeur firmware (src/core) : g++ sur l'ordinateur, sans ESP32.
//   ./host_tests/run.sh
// Ils ne remplacent pas un essai sur le materiel (radio reelle, flash reelle).
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <map>
#include <memory>
#include <random>
#include <set>
#include <string>
#include <tuple>
#include <vector>

#include "../src/core/mesh_nodes.h"
#include "../src/core/mesh_protocol.h"
#include "../src/core/record_ring.h"
#include "../src/core/sha256.h"
#include "../src/core/sync_json.h"

using namespace core;

static int g_failures = 0;
static int g_checks = 0;
#define CHECK(cond)                                                          \
  do {                                                                       \
    g_checks++;                                                              \
    if (!(cond)) {                                                           \
      g_failures++;                                                          \
      std::printf("  ECHEC %s:%d  %s\n", __FILE__, __LINE__, #cond);         \
    }                                                                        \
  } while (0)
#define CHECK_EQ(a, b)                                                                     \
  do {                                                                                     \
    g_checks++;                                                                            \
    const long long _a = (long long)(a), _b = (long long)(b);                              \
    if (_a != _b) {                                                                        \
      g_failures++;                                                                        \
      std::printf("  ECHEC %s:%d  %s == %s  (%lld != %lld)\n", __FILE__, __LINE__, #a, #b, \
                  _a, _b);                                                                 \
    }                                                                                      \
  } while (0)

static std::string hex(const uint8_t* data, size_t len) {
  static const char* digits = "0123456789abcdef";
  std::string out;
  for (size_t i = 0; i < len; i++) {
    out += digits[data[i] >> 4];
    out += digits[data[i] & 15];
  }
  return out;
}

static std::string sha(const std::string& text) {
  Sha256 hash;
  hash.update(reinterpret_cast<const uint8_t*>(text.data()), text.size());
  uint8_t out[32];
  hash.finish(out);
  return hex(out, 32);
}

static std::string hmac(const std::string& key, const std::string& data) {
  uint8_t out[32];
  const Fragment part = {reinterpret_cast<const uint8_t*>(data.data()), data.size()};
  hmacSha256(reinterpret_cast<const uint8_t*>(key.data()), key.size(), &part, 1, out);
  return hex(out, 32);
}

// ------------------------------------------------------------ SHA / HMAC
static void testSha256() {
  std::printf("SHA-256 / HMAC-SHA256 (vecteurs FIPS 180-2 et RFC 4231)\n");
  CHECK(sha("") == "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  CHECK(sha("abc") == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  CHECK(sha("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq") ==
        "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
  {
    Sha256 hash;  // 1 000 000 x 'a', par morceaux irreguliers
    const std::string chunk(997, 'a');
    size_t total = 0;
    while (total + chunk.size() <= 1000000) {
      hash.update(reinterpret_cast<const uint8_t*>(chunk.data()), chunk.size());
      total += chunk.size();
    }
    const std::string rest(1000000 - total, 'a');
    hash.update(reinterpret_cast<const uint8_t*>(rest.data()), rest.size());
    uint8_t out[32];
    hash.finish(out);
    CHECK(hex(out, 32) == "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0");
  }
  CHECK(hmac(std::string(20, '\x0b'), "Hi There") ==
        "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7");
  CHECK(hmac("Jefe", "what do ya want for nothing?") ==
        "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
  CHECK(hmac(std::string(131, '\xaa'), "Test Using Larger Than Block-Size Key - Hash Key First") ==
        "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54");
  const uint8_t a[4] = {1, 2, 3, 4}, b[4] = {1, 2, 3, 5};
  CHECK(constantTimeEqual(a, a, 4));
  CHECK(!constantTimeEqual(a, b, 4));
}

// ----------------------------------------------------------- Protocole
static uint8_t KEY[kMeshKeyLen];
static uint8_t OTHER_KEY[kMeshKeyLen];

static MacAddr mac(uint8_t last) {
  MacAddr m = {{0x24, 0xD7, 0xEB, 0x00, 0x00, last}};
  return m;
}

// Identifiant logique deterministe d'une couveuse simulee (CLOUD_INCUBATOR_ID).
static Identity identityFor(const MacAddr& m, const char* name) {
  Identity id;
  for (size_t i = 0; i < kIncubatorIdLen; i++) id.id[i] = (uint8_t)(0x40 + i * 3 + m.b[5]);
  id.id[6] = (uint8_t)((id.id[6] & 0x0F) | 0x40);  // UUID version 4
  id.id[8] = (uint8_t)((id.id[8] & 0x3F) | 0x80);  // variante RFC 4122
  std::snprintf(id.name, sizeof(id.name), "%s", name);
  std::snprintf(id.fw, sizeof(id.fw), "0.6.0");
  return id;
}

// Persistance simulee (NVS) : survit aux redemarrages du module.
struct MemConfig : IMeshConfig {
  bool assigned = false;
  MacAddr master = {};
  uint8_t masterId[kIncubatorIdLen] = {};
  std::string masterName;
  bool masterRole = false;
  int identifies = 0;
  int requestCleared = 0;
  int writes = 0;
  bool failWrites = false;
  std::vector<Member> members;
  void clearRequestedMaster() override { requestCleared++; }
  bool saveAssignment(const MacAddr& m, const uint8_t id[kIncubatorIdLen], const char* name) override {
    if (failWrites) return false;
    writes++;
    assigned = true;
    master = m;
    std::memcpy(masterId, id, kIncubatorIdLen);
    masterName = name;
    return true;
  }
  bool clearAssignment() override {
    if (failWrites) return false;
    writes++;
    assigned = false;
    master = MacAddr();
    std::memset(masterId, 0, sizeof(masterId));
    masterName.clear();
    return true;
  }
  bool becomeMaster() override {
    if (failWrites) return false;
    masterRole = true;
    return true;
  }
  void identify() override { identifies++; }
  bool saveMembers(const Member* m, size_t n) override {
    members.assign(m, m + n);
    return true;
  }
};

static void testProtocol() {
  std::printf("Trames ESP-NOW : authentification, liaison aux MAC, anti-rejeu, codecs\n");
  const MacAddr m = mac(1), s = mac(2), x = mac(3);
  char text[13];
  m.toHex(text);
  CHECK(std::string(text) == "24D7EB000001");
  MacAddr parsed;
  CHECK(MacAddr::fromHex("24:d7:eb:00:00:01", parsed) && parsed == m);
  CHECK(!MacAddr::fromHex("24D7EB00000", parsed));
  CHECK(!MacAddr::fromHex("24D7EB0000011", parsed));
  CHECK(!MacAddr::fromHex("24D7EB00000G", parsed));

  CommandPayload cmd;
  CHECK(uuidToBytes("0f8fad5b-d9cb-469f-a165-70867728950e", cmd.id));
  char uuid[37];
  bytesToUuid(cmd.id, uuid);
  CHECK(std::string(uuid) == "0f8fad5b-d9cb-469f-a165-70867728950e");
  CHECK(!uuidToBytes("0f8fad5b-d9cb-469f-a165-70867728950", cmd.id));
  CHECK(!uuidToBytes("0f8fad5bxd9cb-469f-a165-70867728950e", cmd.id));
  uuidToBytes("0f8fad5b-d9cb-469f-a165-70867728950e", cmd.id);
  cmd.actuator = Actuator::TempSetpoint;
  cmd.pollOnly = true;
  std::strcpy(cmd.action, "37.5");
  uint8_t payload[kMeshMaxPayload];
  const size_t payloadLen = encodeCommand(cmd, payload);

  const FrameHeader header = {MsgType::Command, 0x11111111, 0x22222222, 7};
  uint8_t frame[kMeshMaxFrame];
  const size_t len = encodeFrame(KEY, header, payload, payloadLen, m, s, frame);
  CHECK(len == kMeshHeaderLen + payloadLen + kMeshTagLen);

  FrameHeader decoded;
  const uint8_t* body = nullptr;
  size_t bodyLen = 0;
  CHECK(decodeFrame(KEY, frame, len, m, s, decoded, body, bodyLen) == FrameError::Ok);
  CHECK(decoded.type == MsgType::Command && decoded.senderBoot == 0x11111111 &&
        decoded.echoBoot == 0x22222222 && decoded.seq == 7);
  CommandPayload back;
  CHECK(decodeCommand(body, bodyLen, back));
  CHECK(back.actuator == Actuator::TempSetpoint && back.pollOnly && std::string(back.action) == "37.5");
  CHECK(std::memcmp(back.id, cmd.id, 16) == 0);

  // Mauvaise cle, alteration d'un seul bit, redirection vers un autre module.
  CHECK(decodeFrame(OTHER_KEY, frame, len, m, s, decoded, body, bodyLen) == FrameError::BadTag);
  for (size_t bit = 0; bit < len * 8; bit += 37) {
    uint8_t tampered[kMeshMaxFrame];
    std::memcpy(tampered, frame, len);
    tampered[bit / 8] ^= (uint8_t)(1u << (bit % 8));
    CHECK(decodeFrame(KEY, tampered, len, m, s, decoded, body, bodyLen) != FrameError::Ok);
  }
  CHECK(decodeFrame(KEY, frame, len, m, x, decoded, body, bodyLen) == FrameError::BadTag);
  CHECK(decodeFrame(KEY, frame, len, x, s, decoded, body, bodyLen) == FrameError::BadTag);
  CHECK(decodeFrame(KEY, frame, len - 1, m, s, decoded, body, bodyLen) == FrameError::BadTag);
  CHECK(decodeFrame(KEY, frame, 20, m, s, decoded, body, bodyLen) == FrameError::TooShort);
  uint8_t big[kMeshMaxPayload + 1] = {};
  CHECK(encodeFrame(KEY, header, big, sizeof(big), m, s, frame) == 0);
  CHECK(encodeFrame(KEY, header, big, kMeshMaxPayload, m, s, frame) == kMeshMaxFrame);

  // Anti-rejeu.
  ReplayState state;
  const uint32_t myBoot = 0xABCD;
  FrameHeader h = {MsgType::Live, 100, myBoot, 5};
  CHECK(acceptFrame(state, h, myBoot, true));
  CHECK(!acceptFrame(state, h, myBoot, true));  // doublon
  h.seq = 4;
  CHECK(!acceptFrame(state, h, myBoot, true));  // ancien
  h.seq = 9;
  CHECK(acceptFrame(state, h, myBoot, true));
  h.seq = 10;
  h.echoBoot = 0x1234;  // enregistree avant mon redemarrage
  CHECK(!acceptFrame(state, h, myBoot, true));
  h.echoBoot = myBoot;
  h.senderBoot = 200;  // le pair a redemarre : sa sequence repart de 1
  h.seq = 1;
  CHECK(acceptFrame(state, h, myBoot, true));
  CHECK(!acceptFrame(state, h, myBoot, true));

  // Codecs.
  CompactReading r = {1765000000, -1234, 552, 3780, 55, 40, RF_HEATER | RF_TIME_VALID, 3, 1, 12, -1};
  uint8_t raw[kCompactReadingLen];
  encodeReading(r, raw);
  CompactReading r2;
  decodeReading(raw, r2);
  CHECK(r2.epoch == r.epoch && r2.tempC100 == -1234 && r2.humC10 == 552 && r2.targetTempC100 == 3780 &&
        r2.targetHum == 55 && r2.pwm == 40 && r2.flags == r.flags && r2.turnIntervalH == 3 &&
        r2.phase == 1 && r2.day == 12 && r2.nextTurnS == -1);

  RecordsPayload rp;
  rp.journalId = 0xDEADBEEF;
  rp.prevSeq = 99;
  rp.streamStart = true;
  rp.count = kMaxRecordsPerFrame;
  for (uint8_t i = 0; i < rp.count; i++) rp.records[i] = {100u + i, r};
  const size_t rpLen = encodeRecords(rp, payload);
  CHECK(rpLen + kMeshHeaderLen + kMeshTagLen <= kMeshMaxFrame);
  RecordsPayload rp2;
  CHECK(decodeRecords(payload, rpLen, rp2) && rp2.count == 7 && rp2.records[6].seq == 106 &&
        rp2.prevSeq == 99 && rp2.streamStart);
  payload[4] = 100;  // prevSeq >= premiere sequence
  CHECK(!decodeRecords(payload, rpLen, rp2));
  payload[4] = 99;
  payload[10 + 28] ^= 1;  // seq du 2e enregistrement : lot non contigu
  CHECK(!decodeRecords(payload, rpLen, rp2));
  CHECK(!decodeRecords(payload, rpLen - 1, rp2));

  LivePayload live = {};
  live.reading = r;
  live.journalId = 5;
  live.headSeq = 10;
  live.ackedSeq = 8;
  std::strcpy(live.fw, "0.5.0");
  const size_t liveLen = encodeLive(live, payload);
  LivePayload live2;
  CHECK(decodeLive(payload, liveLen, live2) && live2.headSeq == 10 && std::string(live2.fw) == "0.5.0");
  live.ackedSeq = 11;
  encodeLive(live, payload);
  CHECK(!decodeLive(payload, liveLen, live2));

  CommandStatusPayload st = {{}, CmdResult::Executing, 0};
  CHECK(decodeCommandStatus(payload, encodeCommandStatus(st, payload), st));
  payload[16] = 9;
  CHECK(!decodeCommandStatus(payload, 18, st));

  uint8_t bad[24] = {};
  bad[17] = 0;
  CHECK(!decodeCommand(bad, 18, back));  // action vide
  bad[17] = 2;
  bad[18] = 'o';
  bad[19] = '\n';
  CHECK(!decodeCommand(bad, 20, back));  // caractere de controle

  BeaconPayload beacon = {1765000000, true, 6, true};
  BeaconPayload beacon2;
  CHECK(decodeBeacon(payload, encodeBeacon(beacon, payload), beacon2) && beacon2.channel == 6);
  beacon.channel = 0;
  CHECK(!decodeBeacon(payload, encodeBeacon(beacon, payload), beacon2));

  CHECK(actuatorFromName("hum_setpoint") == Actuator::HumSetpoint);
  CHECK(actuatorFromName("rm -rf") == Actuator::Unknown);
  CHECK(std::string(actuatorName(Actuator::SetTime)) == "set_time");
  CHECK(actuatorFromName("reboot") == Actuator::Reboot);
  CHECK(actuatorFromName("factory_reset") == Actuator::FactoryReset);
  CHECK(actuatorFromName("cycle") == Actuator::Cycle);
  CHECK(actuatorFromName("profile_name") == Actuator::ProfileName);
  CHECK(actuatorFromName("hw_test") == Actuator::HwTest);
  CHECK(std::string(actuatorName(Actuator::SetName)) == "set_name");

  // Nom de couveuse (24 octets, UTF-8) transmis au SLAVE sans perte.
  CommandPayload named = {};
  named.actuator = Actuator::SetName;
  std::strcpy(named.action, "Couveuse \xC3\xA9table 1234567");  // 24 octets
  CHECK(std::strlen(named.action) == kMaxActionLen);
  uint8_t namedBuf[48];
  CommandPayload namedBack;
  const size_t namedLen = encodeCommand(named, namedBuf);
  CHECK(namedLen + kMeshHeaderLen + kMeshTagLen <= kMeshMaxFrame);
  CHECK(decodeCommand(namedBuf, namedLen, namedBack) && namedBack.actuator == Actuator::SetName &&
        std::string(namedBack.action) == named.action);
  CHECK(std::string(cmdResultApiName(CmdResult::Succeeded)) == "acknowledged");
}

// -------------------------------------------------------------- Journal
class MemStorage : public Storage {
 public:
  explicit MemStorage(size_t size) : data(size, 0xFF) {}
  bool read(uint32_t offset, void* buffer, size_t len) override {
    if (offset + len > data.size()) return false;
    std::memcpy(buffer, data.data() + offset, len);
    return true;
  }
  bool write(uint32_t offset, const void* buffer, size_t len) override {
    if (offset + len > data.size()) return false;
    if (failAfterBytes >= 0) {
      // Coupure de courant : seuls les premiers octets sont ecrits.
      const size_t n = (size_t)failAfterBytes < len ? (size_t)failAfterBytes : len;
      std::memcpy(data.data() + offset, buffer, n);
      failAfterBytes -= (long)n;
      if (n < len) {
        failAfterBytes = 0;
        return false;
      }
      return true;
    }
    std::memcpy(data.data() + offset, buffer, len);
    writes++;
    return true;
  }
  std::vector<uint8_t> data;
  long failAfterBytes = -1;
  size_t writes = 0;
};

static void record(uint8_t* out, uint32_t value) {
  CompactReading r = {};
  r.epoch = value;
  r.tempC100 = (int16_t)(value % 4000);
  encodeReading(r, out);
}
static uint32_t recordValue(const uint8_t* in) {
  CompactReading r;
  decodeReading(in, r);
  return r.epoch;
}

static void testRecordRing() {
  std::printf("Journal flash : persistance, debordement, coupure pendant ecriture, corruption\n");
  const uint32_t capacity = 50;
  MemStorage flash(RecordRing::fileSize(capacity, kCompactReadingLen));
  uint8_t raw[kCompactReadingLen];
  {
    RecordRing ring;
    CHECK(ring.begin(&flash, capacity, kCompactReadingLen, 0x1111));
    CHECK_EQ(ring.headSeq(), 0);
    CHECK_EQ(ring.pending(), 0);
    CHECK(!ring.readBySeq(1, raw));
    for (uint32_t i = 1; i <= 30; i++) {
      record(raw, 1000 + i);
      uint32_t seq = 0;
      CHECK(ring.append(raw, &seq) && seq == i);
    }
    ring.ack(12);
    CHECK(ring.persist());
    ring.ack(5);  // un accuse plus ancien ne recule pas
    CHECK_EQ(ring.ackedSeq(), 12);
    ring.ack(1000);  // borne a la tete
    CHECK_EQ(ring.ackedSeq(), 30);
    // Non persiste : perdu au redemarrage, les mesures seront renvoyees (sans perte).
  }
  {
    RecordRing ring;  // redemarrage
    CHECK(ring.begin(&flash, capacity, kCompactReadingLen, 0x2222));
    CHECK_EQ(ring.journalId(), 0x1111);
    CHECK_EQ(ring.headSeq(), 30);
    CHECK_EQ(ring.ackedSeq(), 12);
    CHECK_EQ(ring.pending(), 18);
    CHECK(ring.readBySeq(13, raw) && recordValue(raw) == 1013);

    // Debordement : 40 de plus dans 50 places -> 20 ecrasees, dont 6 non confirmees.
    for (uint32_t i = 31; i <= 70; i++) {
      record(raw, 1000 + i);
      CHECK(ring.append(raw));
    }
    CHECK_EQ(ring.count(), 50);
    CHECK_EQ(ring.oldestSeq(), 21);
    CHECK_EQ(ring.lost(), 8);  // sequences 13..20
    CHECK_EQ(ring.ackedSeq(), 20);
    CHECK(!ring.readBySeq(20, raw));
    CHECK(ring.readBySeq(21, raw) && recordValue(raw) == 1021);
    CHECK(ring.readBySeq(70, raw) && recordValue(raw) == 1070);

    // Coupure de courant au milieu de l'ecriture de l'en-tete.
    record(raw, 1071);
    flash.failAfterBytes = 4 + kCompactReadingLen + 4 + 10;  // emplacement OK, en-tete tronque
    CHECK(!ring.append(raw));
    flash.failAfterBytes = -1;
  }
  {
    RecordRing ring;
    CHECK(ring.begin(&flash, capacity, kCompactReadingLen, 0x3333));
    CHECK_EQ(ring.journalId(), 0x1111);  // l'autre copie de l'en-tete est intacte
    CHECK_EQ(ring.headSeq(), 70);        // la mesure 71 n'est pas comptee
    CHECK(ring.readBySeq(70, raw) && recordValue(raw) == 1070);
    record(raw, 1071);
    uint32_t seq = 0;
    CHECK(ring.append(raw, &seq) && seq == 71);

    // Emplacement corrompu : detecte, jamais transmis tel quel.
    flash.data[128 + ((60 - 1) % capacity) * (4 + kCompactReadingLen + 4) + 6] ^= 0x40;
    CHECK(!ring.readBySeq(60, raw));
    CHECK(ring.readBySeq(61, raw));
  }
  {
    // En-tetes illisibles (flash effacee) : nouveau journal, nouvel identifiant.
    std::fill(flash.data.begin(), flash.data.begin() + 128, 0x00);
    RecordRing ring;
    CHECK(ring.begin(&flash, capacity, kCompactReadingLen, 0x4444));
    CHECK_EQ(ring.journalId(), 0x4444);
    CHECK_EQ(ring.headSeq(), 0);
    // Format different (capacite modifiee par une mise a jour) : nouveau journal.
    RecordRing other;
    CHECK(other.begin(&flash, capacity - 1, kCompactReadingLen, 0x5555));
    CHECK_EQ(other.journalId(), 0x5555);
  }
  RecordRing invalid;
  CHECK(!invalid.begin(&flash, 0, kCompactReadingLen, 1));
  CHECK(!invalid.begin(nullptr, 10, kCompactReadingLen, 1));
}

// ============================================================ Simulation
// Temps simule, radio avec pertes, serveur factice reproduisant les regles du
// backend (dedoublonnage module/journal/sequence, relivraison des commandes,
// etats monotones, interrogation).
static uint32_t g_now = 0;
static std::mt19937 g_rng(12345);
static bool chance(double p) { return std::uniform_real_distribution<double>(0, 1)(g_rng) < p; }

struct SimClock : IClock {
  uint32_t bootAt = 0;
  bool valid = false;
  int64_t offset = 0;
  uint32_t millis() override { return g_now - bootAt; }
  uint32_t epoch() override { return (uint32_t)(1765000000 + g_now / 1000 + offset); }
  bool timeValid() override { return valid; }
  void setEpoch(uint32_t e) override {
    offset = (int64_t)e - (1765000000 + g_now / 1000);
    valid = true;
  }
};

// Equipements physiques d'une couveuse (survivent aux redemarrages).
struct FakeIncubator : IExecutor, IReadingSource {
  SimClock* clock = nullptr;
  std::map<std::string, int> executions;
  bool motorRunning = false;
  uint32_t motorUntil = 0;
  uint32_t motorMs = 3000;
  bool sensorFault = false;
  CmdResult execute(Actuator a, const char* action, uint8_t& detail) override {
    executions[std::string(actuatorName(a)) + ":" + action]++;
    if (a == Actuator::TurningMotor) {
      if (motorRunning) {
        detail = CD_BUSY;
        return CmdResult::Failed;
      }
      motorRunning = true;
      motorUntil = g_now + motorMs;
      return CmdResult::Executing;
    }
    if (a == Actuator::Unknown) {
      detail = CD_UNSUPPORTED;
      return CmdResult::Failed;
    }
    return CmdResult::Succeeded;
  }
  CmdResult poll(uint8_t&) override {
    if (motorRunning && (int32_t)(g_now - motorUntil) >= 0) {
      motorRunning = false;
      return CmdResult::Succeeded;
    }
    return motorRunning ? CmdResult::Executing : CmdResult::None;
  }
  CompactReading reading() override {
    CompactReading r = {};
    r.epoch = clock->epoch();
    r.tempC100 = sensorFault ? kInvalidTemp : 3760;
    r.humC10 = sensorFault ? kInvalidHum : 550;
    r.targetTempC100 = 3780;
    r.targetHum = 55;
    r.pwm = 42;
    r.turnIntervalH = 3;
    r.day = 4;
    r.flags = (clock->timeValid() ? (uint32_t)RF_TIME_VALID : 0u) | RF_HEATER | RF_TURN_AUTO |
              (sensorFault ? (uint32_t)RF_SENSOR_FAULT : 0u);
    r.nextTurnS = -1;
    return r;
  }
};

struct Frame {
  MacAddr src, dst;
  std::vector<uint8_t> bytes;
};

struct SimNet;
struct SimTransport : ITransport {
  SimNet* net = nullptr;
  MacAddr self = {};
  bool send(const MacAddr& dst, const uint8_t* data, size_t len) override;
};

struct SimNet {
  std::vector<Frame> queue;
  std::vector<Frame> captured;  // tout ce qu'un attaquant a pu enregistrer
  std::vector<Frame> received;  // trames unicast effectivement recues par leur destinataire
  double loss = 0.2;
  std::set<std::string> isolated;  // modules hors de portee
  size_t sent = 0;
  static std::string key(const MacAddr& m) {
    char t[13];
    m.toHex(t);
    return t;
  }
};

bool SimTransport::send(const MacAddr& dst, const uint8_t* data, size_t len) {
  Frame f{self, dst, std::vector<uint8_t>(data, data + len)};
  net->queue.push_back(f);
  net->captured.push_back(f);
  net->sent++;
  return true;
}

struct SlaveSim {
  MacAddr mac;
  SimClock clock;
  FakeIncubator incubator;
  SimTransport transport;
  MemStorage flash{RecordRing::fileSize(4000, kCompactReadingLen)};
  RecordRing journal;
  std::unique_ptr<SlaveCore> core;
  MemConfig config;
  bool powered = true;
  uint32_t boots = 0;
  void boot(SimNet& net, const MeshTiming& timing) {
    boots++;
    clock.bootAt = g_now;
    clock.valid = false;  // pas d'horloge RTC dans cette simulation
    clock.offset = 0;
    incubator.clock = &clock;
    incubator.motorRunning = false;
    transport.net = &net;
    transport.self = mac;
    journal = RecordRing();
    journal.begin(&flash, 4000, kCompactReadingLen, 0x5000 + mac.b[5]);
    core.reset(new SlaveCore(KEY, mac, 0xA0000000u + mac.b[5] * 256 + boots, "0.5.0", transport, clock,
                             incubator, journal, incubator, timing));
    core->setIdentity(identityFor(mac, "Couveuse"));
    core->setConfig(&config);
    core->setRadioChannel(6);
    if (config.assigned) core->restoreAssignment(config.master, config.masterId, config.masterName.c_str());
  }
};

struct ServerCommand {
  uint8_t id[16];
  MacAddr target;
  Actuator actuator;
  std::string action;
  std::string status = "pending";
  uint32_t createdAt = 0, deliveredAt = 0, updatedAt = 0;
  int deliveries = 0;
};

static int rank(const std::string& s) {
  static const char* order[] = {"pending", "delivered", "received", "executing", "acknowledged", "failed", "expired"};
  for (int i = 0; i < 7; i++)
    if (s == order[i]) return i >= 4 ? 4 : i;
  return -1;
}

struct FakeServer {
  std::set<std::tuple<std::string, uint32_t, uint32_t>> stored;
  size_t duplicates = 0;
  std::deque<ServerCommand> commands;
  bool online = true;
  double responseLoss = 0.1;  // reponse HTTP perdue apres traitement

  // Meme logique que web/server/gateway.js (deliverCommands / expireCommands).
  void sync(MasterCore& master) {
    if (!online) return;
    MasterCore::UploadPlan plan;
    std::vector<std::tuple<std::string, uint32_t, uint32_t>> records;
    std::vector<std::pair<std::vector<uint8_t>, CmdResult>> updates;
    master.collect(
        plan, 200,
        [&](const MacAddr& m, uint32_t j, const JournalRecord& r) { records.emplace_back(SimNet::key(m), j, r.seq); },
        [&](const uint8_t* id, CmdResult s, uint8_t) { updates.emplace_back(std::vector<uint8_t>(id, id + 16), s); });
    for (auto& r : records) {
      if (!stored.insert(r).second) duplicates++;
    }
    for (auto& u : updates) {
      for (auto& c : commands) {
        if (std::memcmp(c.id, u.first.data(), 16) != 0) continue;
        const std::string next = cmdResultApiName(u.second);
        if (rank(next) > rank(c.status) && rank(c.status) < 4) {
          c.status = next;
          c.updatedAt = g_now;
        }
      }
    }
    for (auto& c : commands) {
      const uint32_t age = g_now - c.createdAt;
      const bool urgent = c.actuator == Actuator::TurningMotor || c.actuator == Actuator::Pump;
      if (c.status == "pending" && urgent && age > 300000) c.status = "expired";
      if (c.status == "delivered" && c.deliveries >= 5 && g_now - c.deliveredAt > 30000) c.status = "expired";
      if ((c.status == "received" || c.status == "executing") && g_now - c.updatedAt > 600000) c.status = "expired";
    }
    std::vector<std::pair<ServerCommand*, bool>> deliver;
    for (auto& c : commands) {
      if (c.status == "pending" || (c.status == "delivered" && c.deliveries < 5 && g_now - c.deliveredAt > 30000)) {
        c.status = "delivered";
        c.deliveredAt = c.updatedAt = g_now;
        c.deliveries++;
        deliver.emplace_back(&c, false);
      } else if ((c.status == "received" || c.status == "executing") && g_now - c.deliveredAt > 60000 &&
                 g_now - c.updatedAt > 60000) {
        c.deliveredAt = g_now;
        deliver.emplace_back(&c, true);
      }
    }
    if (chance(responseLoss)) return;  // le MASTER ne sait pas que tout a ete enregistre
    master.uploadSucceeded(plan);
    for (auto& d : deliver) {
      master.submit(d.first->id, d.first->target, d.first->actuator, d.first->action.c_str(), true, d.second);
    }
  }

  ServerCommand& add(const MacAddr& target, Actuator a, const std::string& action) {
    ServerCommand c;
    for (int i = 0; i < 16; i++) c.id[i] = (uint8_t)(g_rng() & 0xFF);
    c.target = target;
    c.actuator = a;
    c.action = action;
    c.createdAt = g_now;
    commands.push_back(c);
    return commands.back();
  }
};

struct World {
  MeshTiming timing;
  SimNet net;
  FakeServer server;
  MacAddr masterMac = mac(0x10);
  SimClock masterClock;
  FakeIncubator masterIncubator;
  SimTransport masterTransport;
  MemStorage masterFlash{RecordRing::fileSize(4000, kCompactReadingLen)};
  RecordRing masterJournal;
  std::unique_ptr<MasterCore> master;
  MemConfig masterConfig;
  bool masterPowered = true;
  uint32_t masterBoots = 0;
  std::vector<std::unique_ptr<SlaveSim>> slaves;
  bool syncEnabled = true;

  void bootMaster() {
    masterBoots++;
    masterClock.bootAt = g_now;
    masterClock.valid = true;  // heure du serveur (server_time) ou RTC
    masterIncubator.clock = &masterClock;
    masterIncubator.motorRunning = false;
    masterTransport.net = &net;
    masterTransport.self = masterMac;
    masterJournal = RecordRing();
    masterJournal.begin(&masterFlash, 4000, kCompactReadingLen, 0x7000);
    master.reset(new MasterCore(KEY, masterMac, 0xB0000000u + masterBoots, masterTransport, masterClock,
                                masterIncubator, masterJournal, timing));
    master->setChannel(6);
    master->setIdentity(identityFor(masterMac, "Maitre"));
    master->setConfig(&masterConfig);
    for (const auto& m : masterConfig.members) master->restoreMember(m.mac, m.id, m.name);
  }

  // Couveuse deja associee a ce MASTER (configuration memorisee des deux cotes).
  SlaveSim& addSlave(uint8_t last, bool associated = true) {
    auto s = std::unique_ptr<SlaveSim>(new SlaveSim());
    s->mac = mac(last);
    if (associated) {
      const Identity masterId = identityFor(masterMac, "Maitre");
      s->config.saveAssignment(masterMac, masterId.id, masterId.name);
      IMeshConfig::Member m;
      m.mac = s->mac;
      std::memcpy(m.id, identityFor(s->mac, "").id, kIncubatorIdLen);
      std::snprintf(m.name, sizeof(m.name), "Couveuse");
      masterConfig.members.push_back(m);
      if (master) master->restoreMember(m.mac, m.id, m.name);
    }
    s->boot(net, timing);
    slaves.push_back(std::move(s));
    return *slaves.back();
  }

  void deliver() {
    std::vector<Frame> frames;
    frames.swap(net.queue);
    for (auto& f : frames) {
      auto reach = [&](const MacAddr& to) {
        if (net.isolated.count(SimNet::key(to)) || net.isolated.count(SimNet::key(f.src))) return false;
        return !chance(net.loss);
      };
      if ((f.dst.isBroadcast() || f.dst == masterMac) && masterPowered && f.src != masterMac && reach(masterMac)) {
        master->onFrame(f.src, f.dst, f.bytes.data(), f.bytes.size());
        if (!f.dst.isBroadcast()) net.received.push_back(f);
      }
      for (auto& s : slaves) {
        if (!s->powered || f.src == s->mac) continue;
        if ((f.dst.isBroadcast() || f.dst == s->mac) && reach(s->mac)) {
          s->core->onFrame(f.src, f.dst, f.bytes.data(), f.bytes.size());
          if (!f.dst.isBroadcast()) net.received.push_back(f);
        }
      }
    }
  }

  void step() {
    g_now += 50;
    if (masterPowered) {
      master->setCloudOnline(server.online);
      master->tick();
    }
    for (auto& s : slaves) {
      if (s->powered) s->core->tick();
    }
    deliver();
    // Chaque couveuse enregistre une mesure toutes les 10 s, quoi qu'il arrive.
    if (g_now % 10000 == 0) {
      uint8_t raw[kCompactReadingLen];
      for (auto& s : slaves) {
        if (!s->powered) continue;
        encodeReading(s->incubator.reading(), raw);
        s->journal.append(raw);
      }
      if (masterPowered) {
        encodeReading(masterIncubator.reading(), raw);
        masterJournal.append(raw);
      }
    }
    if (masterPowered && syncEnabled && g_now % 5000 == 0) server.sync(*master);
  }

  void run(uint32_t ms) {
    const uint32_t end = g_now + ms;
    while (g_now < end) step();
  }

  size_t slaveRejected() {
    size_t n = 0;
    for (auto& s : slaves) n += s->core->rejectedFrames();
    return n;
  }
};

static void checkJournalsComplete(World& w, const char* label) {
  bool ok = true;
  auto checkOne = [&](const MacAddr& m, const RecordRing& j) {
    // Surete : toute mesure oubliee par un module (accusee) est bien sur le serveur.
    // Vivacite : il ne reste presque rien a transmettre.
    for (uint32_t seq = 1; seq <= j.ackedSeq(); seq++) {
      if (!w.server.stored.count(std::make_tuple(SimNet::key(m), j.journalId(), seq))) {
        ok = false;
        std::printf("    %s : %s seq %u absente du serveur\n", label, SimNet::key(m).c_str(), seq);
        break;
      }
    }
    CHECK_EQ(j.lost(), 0);
    if (j.pending() > 10) std::printf("    %s : %s encore %u en attente (acc %u, tete %u)\n", label, SimNet::key(m).c_str(), j.pending(), j.ackedSeq(), j.headSeq());
    CHECK(j.pending() <= 10);  // <= ~100 s de retard (10 % de reponses HTTP perdues + radio)
  };
  checkOne(w.masterMac, w.masterJournal);
  for (auto& s : w.slaves) checkOne(s->mac, s->journal);
  CHECK(ok);
}

static void testSimulation() {
  std::printf("Simulation : 1 MASTER + 3 SLAVES, 20 %% de pertes radio, 10 %% de reponses HTTP perdues\n");
  World w;
  w.bootMaster();
  for (uint8_t i = 0; i < 3; i++) w.addSlave((uint8_t)(0x20 + i));
  auto& S0 = *w.slaves[0];
  auto& S1 = *w.slaves[1];
  auto& S2 = *w.slaves[2];

  // --- 1. Fonctionnement normal.
  w.run(60000);
  for (auto& s : w.slaves) {
    CHECK(s->core->hasMaster() && s->core->master() == w.masterMac);
    CHECK(s->clock.timeValid());  // heure recue par les balises du MASTER
    CHECK(std::llabs((long long)s->clock.epoch() - (long long)w.masterClock.epoch()) <= 2);
  }
  size_t online = 0;
  for (size_t i = 0; i < w.master->nodeCapacity(); i++) online += w.master->nodeOnline(i) ? 1 : 0;
  CHECK_EQ(online, 3);

  // --- 2. Commandes simultanees vers plusieurs SLAVES et vers le MASTER lui-meme.
  std::vector<ServerCommand*> batch;
  for (int i = 0; i < 12; i++) {
    auto& target = i % 4 == 3 ? w.masterMac : w.slaves[i % 4]->mac;
    batch.push_back(&w.server.add(target, Actuator::HumSetpoint, std::to_string(40 + i)));
  }
  w.server.add(S1.mac, Actuator::TurningMotor, "trigger");
  w.server.add(S1.mac, Actuator::Unknown, "x");
  w.run(60000);
  for (size_t i = 0; i < w.server.commands.size(); i++) {
    auto& c = w.server.commands[i];
    if (c.actuator == Actuator::Unknown) CHECK(c.status == "failed");
    else CHECK(c.status == "acknowledged");
  }
  CHECK_EQ(S1.incubator.executions["turning_motor:trigger"], 1);
  for (int i = 0; i < 12; i++) {
    FakeIncubator& inc = i % 4 == 3 ? w.masterIncubator : w.slaves[i % 4]->incubator;
    CHECK_EQ(inc.executions["hum_setpoint:" + std::to_string(40 + i)], 1);  // exactement une fois
  }

  // --- 3. Coupure d'Internet de 2 h : les couveuses continuent, rien n'est perdu.
  w.server.online = false;
  const uint32_t headBefore = S0.journal.headSeq();
  auto& lateMotor = w.server.add(S2.mac, Actuator::TurningMotor, "trigger");
  w.run(2 * 3600 * 1000);
  CHECK(S0.journal.headSeq() >= headBefore + 700);  // mesures toujours enregistrees
  CHECK(S0.journal.pending() >= 700);
  CHECK(!S0.core->cloudOnline());
  CHECK(S0.core->masterReachable());  // le reseau local reste actif

  // --- 4. Retour d'Internet : rattrapage, retournement trop ancien jamais execute.
  w.server.online = true;
  w.run(10 * 60 * 1000);
  CHECK(lateMotor.status == "expired");
  CHECK_EQ(S2.incubator.executions["turning_motor:trigger"], 0);
  checkJournalsComplete(w, "apres retour d'Internet");
  CHECK(w.server.duplicates > 0);  // reponses perdues : renvois elimines par le serveur

  // --- 5. Redemarrage du MASTER pendant des commandes en cours.
  auto& c1 = w.server.add(S0.mac, Actuator::TempSetpoint, "37.4");
  auto& c2 = w.server.add(S2.mac, Actuator::TurningMotor, "trigger");
  // Livraison au MASTER puis redemarrage immediat (commande en RAM perdue).
  while (c1.status == "pending" || c2.status == "pending") w.step();
  w.master.reset();
  w.masterPowered = false;
  w.run(8000);
  w.bootMaster();
  w.masterPowered = true;
  w.run(5 * 60 * 1000);
  CHECK(c1.status == "acknowledged");
  CHECK(c2.status == "acknowledged");
  CHECK_EQ(S0.incubator.executions["temp_setpoint:37.4"], 1);
  CHECK_EQ(S2.incubator.executions["turning_motor:trigger"], 1);
  checkJournalsComplete(w, "apres redemarrage du MASTER");

  // --- 6. MASTER redemarre APRES « recue » : interrogation sans re-execution.
  // Le retournement dure 3 s : on recommence jusqu'a couper le MASTER entre
  // « recue/en cours » (connu du serveur) et le resultat final.
  S1.incubator.motorMs = 20000;
  int motorRuns = S1.incubator.executions["turning_motor:trigger"];
  bool intercepted = false;
  for (int attempt = 0; attempt < 10 && !intercepted; attempt++) {
    auto& c3 = w.server.add(S1.mac, Actuator::TurningMotor, "trigger");
    while (c3.status == "pending" || c3.status == "delivered") w.step();
    intercepted = c3.status == "received" || c3.status == "executing";
    if (intercepted) {
      w.master.reset();
      w.masterPowered = false;
      w.run(5000);
      w.bootMaster();
      w.masterPowered = true;
    }
    w.run(4 * 60 * 1000);
    CHECK(c3.status == "acknowledged");
    motorRuns++;
    CHECK_EQ(S1.incubator.executions["turning_motor:trigger"], motorRuns);  // jamais deux fois
  }
  CHECK(intercepted);
  S1.incubator.motorMs = 3000;

  // --- 7. SLAVE deconnecte puis redemarre : hors ligne cote MASTER, autonome, rattrape.
  w.net.isolated.insert(SimNet::key(S2.mac));
  auto& c4 = w.server.add(S2.mac, Actuator::HumSetpoint, "61");
  auto& c5 = w.server.add(S2.mac, Actuator::TurningMotor, "trigger");
  w.run(3 * 60 * 1000);
  size_t s2Index = 99;
  for (size_t i = 0; i < w.master->nodeCapacity(); i++)
    if (w.master->node(i).used && w.master->node(i).mac == S2.mac) s2Index = i;
  CHECK(s2Index != 99 && !w.master->nodeOnline(s2Index));
  CHECK(!S2.core->masterReachable());
  CHECK(c4.status == "failed" || c4.status == "expired");
  CHECK(c5.status == "failed" || c5.status == "expired");
  S2.powered = false;
  w.run(1000);
  S2.boot(w.net, w.timing);
  S2.powered = true;
  w.run(20 * 60 * 1000);
  w.net.isolated.clear();
  w.run(10 * 60 * 1000);
  CHECK(w.master->nodeOnline(s2Index));
  CHECK_EQ(S2.incubator.executions["hum_setpoint:61"], 0);   // jamais executee en retard
  CHECK_EQ(S2.incubator.executions["turning_motor:trigger"], 1);  // inchange
  checkJournalsComplete(w, "apres deconnexion du SLAVE");
  CHECK_EQ(S2.journal.journalId(), 0x5000 + S2.mac.b[5]);  // meme journal apres redemarrage

  // --- 8. Attaques radio : cle etrangere, rejeu de trames enregistrees, redirection.
  const auto executionsBefore = S0.incubator.executions;
  const size_t storedBefore = w.server.stored.size();
  const uint32_t rejectedMaster = w.master->rejectedFrames();
  const size_t rejectedSlaves = w.slaveRejected();
  // a) Module non autorise (autre cle) : balise et commande forgees.
  {
    uint8_t payload[64], frame[kMeshMaxFrame];
    BeaconPayload b = {1000, true, 6, true};
    FrameHeader h = {MsgType::Beacon, 1, 0, 1};
    size_t n = encodeFrame(OTHER_KEY, h, payload, encodeBeacon(b, payload), mac(0x66), MacAddr::broadcast(), frame);
    S0.core->onFrame(mac(0x66), MacAddr::broadcast(), frame, n);
    CommandPayload cmd = {};
    cmd.actuator = Actuator::TurningMotor;
    std::strcpy(cmd.action, "trigger");
    h = {MsgType::Command, 1, 0, 2};
    n = encodeFrame(OTHER_KEY, h, payload, encodeCommand(cmd, payload), w.masterMac, S0.mac, frame);
    S0.core->onFrame(w.masterMac, S0.mac, frame, n);
  }
  // b) Rejeu de toutes les trames enregistrees depuis le debut.
  size_t replayed = 0;
  // Trames deja recues : une trame perdue en route puis livree tard par un
  // attaquant n'est pas un rejeu (elle n'a jamais ete traitee).
  const std::vector<Frame> recorded = w.net.received;
  const size_t sentBeforeReplay = w.net.sent;
  for (auto& f : recorded) {
    if (f.dst.isBroadcast()) continue;
    for (auto& s : w.slaves)
      if (f.dst == s->mac) s->core->onFrame(f.src, f.dst, f.bytes.data(), f.bytes.size());
    if (f.dst == w.masterMac) w.master->onFrame(f.src, f.dst, f.bytes.data(), f.bytes.size());
    replayed++;
  }
  CHECK_EQ(w.net.sent, sentBeforeReplay);  // aucune trame rejouee n'a ete acceptee
  // c) Commande destinee a S1 redirigee vers S0.
  const std::vector<Frame> everything = w.net.captured;
  for (auto& f : everything) {
    if (f.dst == S1.mac && f.src == w.masterMac) S0.core->onFrame(f.src, S0.mac, f.bytes.data(), f.bytes.size());
  }
  w.run(30000);
  CHECK(S0.incubator.executions == executionsBefore);
  CHECK(S0.core->master() == w.masterMac);
  CHECK(w.master->rejectedFrames() > rejectedMaster);
  CHECK(w.slaveRejected() > rejectedSlaves + replayed / 4);
  CHECK(std::llabs((long long)S0.clock.epoch() - (long long)w.masterClock.epoch()) <= 2);  // heure non faussee
  CHECK(w.server.stored.size() >= storedBefore);
  std::printf("    trames rejouees : %zu, trames rejetees : MASTER %u, SLAVES %zu\n", replayed,
              w.master->rejectedFrames(), w.slaveRejected());

  // --- 9. Fin : tout est final et coherent.
  w.run(10 * 60 * 1000);
  checkJournalsComplete(w, "fin");
  for (auto& c : w.server.commands) CHECK(rank(c.status) == 4 || c.status == "expired");
  std::printf("    %zu mesures uniques recues, %zu doublons elimines, %zu trames radio\n", w.server.stored.size(),
              w.server.duplicates, w.net.sent);
}

static void testSlavePollOnly() {
  std::printf("SLAVE redemarre : une interrogation de commande inconnue n'execute rien\n");
  g_now = 1000;
  SimNet net;
  SimClock clock;
  FakeIncubator inc;
  inc.clock = &clock;
  SimTransport t;
  t.net = &net;
  t.self = mac(0x41);
  MemStorage flash(RecordRing::fileSize(10, kCompactReadingLen));
  RecordRing journal;
  journal.begin(&flash, 10, kCompactReadingLen, 9);
  const uint32_t slaveBoot = 0x5151;
  SlaveCore slave(KEY, t.self, slaveBoot, "0.5.0", t, clock, inc, journal, inc);
  const MacAddr m = mac(0x40);
  slave.restoreAssignment(m, identityFor(m, "M").id, "M");
  uint8_t payload[64], frame[kMeshMaxFrame];
  uint32_t seq = 0;
  const BeaconPayload beacon = {1765000000, true, 6, true};
  FrameHeader h = {MsgType::Beacon, 0x77, 0, ++seq};
  size_t n = encodeFrame(KEY, h, payload, encodeBeacon(beacon, payload), m, MacAddr::broadcast(), frame);
  slave.onFrame(m, MacAddr::broadcast(), frame, n);
  CHECK(slave.hasMaster());

  auto sendCommand = [&](const char* uuid, bool pollOnly) {
    CommandPayload cmd = {};
    uuidToBytes(uuid, cmd.id);
    cmd.actuator = Actuator::TurningMotor;
    cmd.pollOnly = pollOnly;
    std::strcpy(cmd.action, "trigger");
    FrameHeader ch = {MsgType::Command, 0x77, slaveBoot, ++seq};
    const size_t len = encodeFrame(KEY, ch, payload, encodeCommand(cmd, payload), m, t.self, frame);
    net.queue.clear();
    slave.onFrame(m, t.self, frame, len);
    CHECK_EQ(net.queue.size(), 1);
    FrameHeader rh;
    const uint8_t* body = nullptr;
    size_t bodyLen = 0;
    CommandStatusPayload status = {};
    CHECK(decodeFrame(KEY, net.queue[0].bytes.data(), net.queue[0].bytes.size(), t.self, m, rh, body, bodyLen) ==
          FrameError::Ok);
    CHECK(decodeCommandStatus(body, bodyLen, status));
    return status;
  };
  auto unknown = sendCommand("11111111-2222-4333-8444-555555555555", true);
  CHECK(unknown.result == CmdResult::Failed && unknown.detail == CD_LOST);
  CHECK_EQ(inc.executions["turning_motor:trigger"], 0);
  auto again = sendCommand("11111111-2222-4333-8444-555555555555", false);  // meme id : etat memorise
  CHECK(again.result == CmdResult::Failed);
  CHECK_EQ(inc.executions["turning_motor:trigger"], 0);
  auto fresh = sendCommand("aaaaaaaa-2222-4333-8444-555555555555", false);
  CHECK(fresh.result == CmdResult::Executing);
  auto polled = sendCommand("aaaaaaaa-2222-4333-8444-555555555555", true);
  CHECK(polled.result == CmdResult::Executing);
  CHECK_EQ(inc.executions["turning_motor:trigger"], 1);
}

// Produit le corps EXACT envoye par le MASTER a POST /gateway/sync ; le test
// web/server/firmware-contract.test.js le soumet au vrai backend (PostgreSQL).
static void testSyncJson() {
  std::printf("JSON de synchronisation : borne, valide, fixture pour le test backend\n");
  g_now = 0;
  World w;
  w.net.loss = 0.0;
  w.syncEnabled = false;  // le MASTER accumule, rien n'est confirme
  w.bootMaster();
  for (uint8_t i = 0; i < 2; i++) w.addSlave((uint8_t)(0x20 + i));
  auto& A = *w.slaves[0];
  auto& B = *w.slaves[1];
  // Premier enregistrement de A avant toute balise : heure non fiable.
  uint8_t raw[kCompactReadingLen];
  encodeReading(A.incubator.reading(), raw);
  A.journal.append(raw);
  w.run(25000);
  B.incubator.sensorFault = true;
  w.run(20000);
  // Commandes : une reussie (A), une inconnue (B) -> echec avec detail.
  uint8_t ok[16], bad[16];
  uuidToBytes("4b2a0c6e-0d8f-4b8e-9a59-1f6f5b7e2a01", ok);
  uuidToBytes("4b2a0c6e-0d8f-4b8e-9a59-1f6f5b7e2a02", bad);
  CHECK(w.master->submit(ok, A.mac, Actuator::HumSetpoint, "57", true) == MasterCore::Submit::Accepted);
  CHECK(w.master->submit(bad, B.mac, Actuator::Unknown, "x", true) == MasterCore::Submit::Invalid);
  w.run(5000);
  // B devient injoignable.
  w.net.isolated.insert(SimNet::key(B.mac));
  w.run(20000);

  static char body[28 * 1024];
  MasterCore::UploadPlan plan;
  const SyncBodyResult result =
      buildSyncBody(*w.master, w.masterMac, w.masterIncubator.reading(), "0.5.0", 30, plan, body, sizeof(body));
  CHECK(result.ok);
  CHECK(result.records > 10);
  CHECK_EQ(plan.updateCount, 2);
  int depth = 0, minDepth = 0;
  bool inString = false;
  for (const char* c = body; *c; c++) {
    if (*c == '"' && (c == body || c[-1] != '\\')) inString = !inString;
    if (inString) continue;
    if (*c == '{' || *c == '[') depth++;
    if (*c == '}' || *c == ']') depth--;
    if (depth < minDepth) minDepth = depth;
  }
  CHECK(depth == 0 && minDepth == 0 && !inString);
  CHECK(std::strstr(body, "\"temperature\":null") != nullptr);  // sonde en defaut : null, pas 0
  CHECK(std::strstr(body, "\"tv\":false") != nullptr);          // heure non fiable signalee
  CHECK(std::strstr(body, "nan") == nullptr && std::strstr(body, "inf") == nullptr);
  CHECK(std::strstr(body, "wifi_rssi") == nullptr);  // force inconnue : champ absent
  {
    static char withRssi[20000];
    MasterCore::UploadPlan rssiPlan;
    const SyncBodyResult r = buildSyncBody(*w.master, w.masterMac, w.masterIncubator.reading(), "0.5.0", 0, rssiPlan,
                                           withRssi, sizeof(withRssi), -61);
    CHECK(r.ok && std::strstr(withRssi, "\"wifi_rssi\":-61") != nullptr);
  }

  // Un tampon trop petit ne produit jamais de requete tronquee.
  static char tiny[600];
  MasterCore::UploadPlan tinyPlan;
  const SyncBodyResult small =
      buildSyncBody(*w.master, w.masterMac, w.masterIncubator.reading(), "0.5.0", 30, tinyPlan, tiny, sizeof(tiny));
  CHECK(!small.ok);
  CHECK_EQ(tinyPlan.itemCount, 0);
  CHECK(!tinyPlan.hasOwn);
  // Place pour peu d'enregistrements : limite calculee, jamais de debordement.
  static char medium[7000];
  MasterCore::UploadPlan mediumPlan;
  const SyncBodyResult mid = buildSyncBody(*w.master, w.masterMac, w.masterIncubator.reading(), "0.5.0", 30,
                                           mediumPlan, medium, sizeof(medium));
  CHECK(mid.ok);
  CHECK(mid.records <= mid.recordLimit && mid.recordLimit < 30);

  const char* dir = std::getenv("FIXTURE_DIR");
  if (dir) {
    const std::string base(dir);
    if (FILE* f = std::fopen((base + "/firmware-sync-body.json").c_str(), "w")) {
      std::fputs(body, f);
      std::fclose(f);
    }
    if (FILE* f = std::fopen((base + "/firmware-sync-meta.json").c_str(), "w")) {
      char uuidM[37], uuidA[37], uuidB[37];
      bytesToUuid(identityFor(w.masterMac, "").id, uuidM);
      bytesToUuid(identityFor(A.mac, "").id, uuidA);
      bytesToUuid(identityFor(B.mac, "").id, uuidB);
      std::fprintf(f,
                   "{\"master\":\"%s\",\"slaves\":[\"%s\",\"%s\"],\"ids\":{\"%s\":\"%s\",\"%s\":\"%s\",\"%s\":\"%s\"},"
                   "\"records\":%zu,"
                   "\"commands\":[{\"id\":\"4b2a0c6e-0d8f-4b8e-9a59-1f6f5b7e2a01\",\"hw\":\"%s\",\"actuator\":\"hum_setpoint\","
                   "\"action\":\"57\",\"expect\":\"acknowledged\"},"
                   "{\"id\":\"4b2a0c6e-0d8f-4b8e-9a59-1f6f5b7e2a02\",\"hw\":\"%s\",\"actuator\":\"pump\","
                   "\"action\":\"on\",\"expect\":\"failed\"}]}\n",
                   SimNet::key(w.masterMac).c_str(), SimNet::key(A.mac).c_str(), SimNet::key(B.mac).c_str(),
                   SimNet::key(w.masterMac).c_str(), uuidM, SimNet::key(A.mac).c_str(), uuidA,
                   SimNet::key(B.mac).c_str(), uuidB, result.records, SimNet::key(A.mac).c_str(), SimNet::key(B.mac).c_str());
      std::fclose(f);
    }
    std::printf("    fixture ecrite dans %s (%zu octets, %zu enregistrements)\n", dir, std::strlen(body), result.records);
  }
}

static void testFanModeJson() {
  std::printf("Mode du ventilateur dans les mesures\n");
  char out[720];  // même taille que les tampons du firmware
  CompactReading r = {1765000000, 3750, 550, 3750, 55, 40, RF_TIME_VALID, 3, 1, 12, -1};
  CHECK(readingFields(r, out, sizeof(out)) && std::strstr(out, "\"fan_mode\":0") != nullptr);
  CHECK(readingFields(r, out, sizeof(out), true) && std::strstr(out, "fan_mode") == nullptr);  // compact : auto omis
  r.flags |= RF_FAN_FORCE_ON;
  CHECK(readingFields(r, out, sizeof(out), true) && std::strstr(out, "\"fan_mode\":1") != nullptr);
  r.flags = (r.flags & ~RF_FAN_FORCE_ON) | RF_FAN_FORCE_OFF;
  CHECK(readingFields(r, out, sizeof(out)) && std::strstr(out, "\"fan_mode\":2") != nullptr);
}

static void testIndependentMasters() {
  std::printf("Deux MASTER independants (cles differentes) a portee l'un de l'autre\n");
  // Chaque installation a sa propre cle reseau : les SLAVES ne s'attachent qu'a
  // leur MASTER, meme s'ils entendent l'autre en premier.
  g_now = 0;
  MeshTiming timing;
  SimNet net;
  net.loss = 0.0;
  SimClock c1, c2, cs;
  c1.valid = c2.valid = true;
  FakeIncubator i1, i2, is;
  i1.clock = &c1;
  i2.clock = &c2;
  is.clock = &cs;
  SimTransport t1, t2, ts;
  t1.net = t2.net = ts.net = &net;
  t1.self = mac(0x31);
  t2.self = mac(0x32);
  ts.self = mac(0x33);
  MemStorage f1(RecordRing::fileSize(100, kCompactReadingLen)), f2(f1.data.size()), fs(f1.data.size());
  RecordRing j1, j2, js;
  j1.begin(&f1, 100, kCompactReadingLen, 1);
  j2.begin(&f2, 100, kCompactReadingLen, 2);
  js.begin(&fs, 100, kCompactReadingLen, 3);
  MasterCore m1(OTHER_KEY, t1.self, 11, t1, c1, i1, j1, timing);  // installation voisine
  MasterCore m2(KEY, t2.self, 22, t2, c2, i2, j2, timing);
  SlaveCore slave(KEY, ts.self, 33, "0.5.0", ts, cs, is, js, is, timing);
  m1.setIdentity(identityFor(t1.self, "Voisin"));
  m2.setIdentity(identityFor(t2.self, "Maitre"));
  slave.setIdentity(identityFor(ts.self, "Couveuse"));
  slave.restoreAssignment(t2.self, identityFor(t2.self, "").id, "Maitre");
  m2.restoreMember(ts.self, identityFor(ts.self, "").id, "Couveuse");
  for (int step = 0; step < 400; step++) {
    g_now += 50;
    m1.tick();
    if (step > 100) m2.tick();  // le bon MASTER demarre plus tard
    slave.tick();
    std::vector<Frame> frames;
    frames.swap(net.queue);
    for (auto& f : frames) {
      if (f.src != t1.self && (f.dst.isBroadcast() || f.dst == t1.self)) m1.onFrame(f.src, f.dst, f.bytes.data(), f.bytes.size());
      if (f.src != t2.self && (f.dst.isBroadcast() || f.dst == t2.self)) m2.onFrame(f.src, f.dst, f.bytes.data(), f.bytes.size());
      if (f.src != ts.self && (f.dst.isBroadcast() || f.dst == ts.self)) slave.onFrame(f.src, f.dst, f.bytes.data(), f.bytes.size());
    }
  }
  CHECK(slave.hasMaster() && slave.master() == t2.self);
  CHECK(slave.rejectedFrames() > 0);
  bool seenByM1 = false, seenByM2 = false;
  for (size_t i = 0; i < m1.nodeCapacity(); i++) seenByM1 |= m1.node(i).used;
  for (size_t i = 0; i < m2.nodeCapacity(); i++) seenByM2 |= m2.node(i).used && m2.node(i).mac == ts.self;
  CHECK(!seenByM1);
  CHECK(seenByM2);
}

// Organisation locale : decouverte, association par identifiant, conflits.
static MasterCore::ConfigState waitConfig(World& w, uint32_t request, AssignResult& result) {
  MasterCore::ConfigState state = MasterCore::ConfigState::Pending;
  AssignOp op;
  for (int i = 0; i < 400 && state == MasterCore::ConfigState::Pending; i++) {
    w.step();
    CHECK(w.master->configStatus(request, state, result, op));
  }
  return state;
}

static bool isMember(World& w, const MacAddr& m) {
  for (size_t i = 0; i < w.master->nodeCapacity(); i++)
    if (w.master->node(i).used && w.master->node(i).mac == m) return true;
  return false;
}

// Assistant d'installation : SLAVE configure avec le MASTER choisi.
static void testRequestedMaster() {
  std::printf("Assistant d'installation : le SLAVE demande son MASTER, lui seul l'associe\n");
  g_now = 0;
  World w;
  w.bootMaster();
  SlaveSim& A = w.addSlave(0x60, false);
  SlaveSim& B = w.addSlave(0x61, false);
  uint8_t other[kIncubatorIdLen];
  std::memset(other, 0x42, sizeof(other));
  A.core->setRequestedMaster(identityFor(w.masterMac, "").id);
  B.core->setRequestedMaster(other);  // un autre MASTER (absent)
  w.run(20000);
  CHECK(A.config.assigned && A.core->assigned() && isMember(w, A.mac));
  CHECK(A.config.requestCleared == 1 && idIsZero(A.core->requestedMaster()));
  CHECK(!B.config.assigned && !isMember(w, B.mac));  // jamais adopte par un autre MASTER

  // Retire ensuite : la demande etant oubliee, il n'est pas re-associe.
  uint32_t req = 0;
  AssignResult result = AssignResult::Ok;
  CHECK(w.master->requestConfig(identityFor(A.mac, "").id, AssignOp::Leave, req) == MasterCore::ConfigStart::Started);
  CHECK(waitConfig(w, req, result) == MasterCore::ConfigState::Succeeded);
  w.run(30000);
  CHECK(!A.config.assigned && !isMember(w, A.mac));
}

static void testOrganisation() {
  std::printf("Organisation locale : detection, association par CLOUD_INCUBATOR_ID, conflits, liberation\n");
  g_now = 0;
  World w;
  w.bootMaster();
  SlaveSim& A = w.addSlave(0x50, false);
  SlaveSim& B = w.addSlave(0x51, false);
  SlaveSim& C = w.addSlave(0x52, false);
  w.run(15000);

  // 1. Detection : les trois couveuses sont vues, aucune n'est associee.
  size_t detected = 0;
  for (size_t i = 0; i < w.master->seenCapacity(); i++) {
    if (!w.master->seenFresh(i)) continue;
    const auto& seen = w.master->seen(i);
    CHECK(seen.info.role == NodeRole::Slave && !seen.info.assigned);
    detected++;
  }
  CHECK_EQ(detected, 3);
  CHECK_EQ(w.master->memberCount(), 0);
  CHECK(!A.core->hasMaster() && !A.core->assigned());
  CHECK(A.core->anchored());               // calee sur le canal du MASTER
  CHECK(A.clock.timeValid());              // heure recue sans association
  CHECK(A.journal.pending() > 0);          // mesures gardees par la couveuse

  // 2. Association de A par son identifiant (jamais par sa MAC).
  uint32_t req = 0;
  AssignResult result = AssignResult::Ok;
  const Identity idA = identityFor(A.mac, ""), idB = identityFor(B.mac, ""), idC = identityFor(C.mac, "");
  CHECK(w.master->requestConfig(idA.id, AssignOp::Join, req) == MasterCore::ConfigStart::Started);
  CHECK(waitConfig(w, req, result) == MasterCore::ConfigState::Succeeded);
  CHECK(A.config.assigned && A.config.master == w.masterMac);
  CHECK(idEqual(A.config.masterId, identityFor(w.masterMac, "").id));
  CHECK(A.core->assigned());
  CHECK(isMember(w, A.mac));
  CHECK_EQ(w.masterConfig.members.size(), 1);
  w.run(40000);
  CHECK(A.core->hasMaster());
  CHECK(A.journal.pending() <= 10);         // mesures remontees apres association
  MacAddr routed;
  CHECK(w.master->findById(idA.id, routed) && routed == A.mac);

  // 3. Identification physique avant association (bip / ecran).
  CHECK(w.master->requestConfig(idC.id, AssignOp::Identify, req) == MasterCore::ConfigStart::Started);
  CHECK(waitConfig(w, req, result) == MasterCore::ConfigState::Succeeded);
  CHECK(C.config.identifies >= 1);
  CHECK(!isMember(w, C.mac));

  // 4. Echec d'ecriture NVS : signale, rien d'applique.
  B.config.failWrites = true;
  CHECK(w.master->requestConfig(idB.id, AssignOp::Join, req) == MasterCore::ConfigStart::Started);
  CHECK(waitConfig(w, req, result) == MasterCore::ConfigState::Failed);
  CHECK(result == AssignResult::Storage);
  CHECK(!isMember(w, B.mac) && !B.core->assigned());
  B.config.failWrites = false;
  CHECK(w.master->requestConfig(idB.id, AssignOp::Join, req) == MasterCore::ConfigStart::Started);
  CHECK(waitConfig(w, req, result) == MasterCore::ConfigState::Succeeded);

  // 5. Doublon d'identifiant (meme secrets.h flashe sur deux modules) : refuse.
  Identity clash = identityFor(C.mac, "Copie");
  std::memcpy(clash.id, idB.id, kIncubatorIdLen);
  C.core->setIdentity(clash);
  w.run(8000);
  CHECK(w.master->idConflict(idB.id, B.mac));
  CHECK(w.master->requestConfig(idB.id, AssignOp::Identify, req) == MasterCore::ConfigStart::Conflict);
  CHECK(w.master->requestConfig(identityFor(w.masterMac, "").id, AssignOp::Join, req) ==
        MasterCore::ConfigStart::Conflict);  // identifiant du MASTER lui-meme
  C.core->setIdentity(identityFor(C.mac, "Couveuse"));
  w.run(20000);  // l'ancienne annonce expire
  CHECK(!w.master->idConflict(idB.id, B.mac));

  // 6. Un MASTER ne s'associe pas comme SLAVE ; identifiant inconnu.
  uint8_t unknown[kIncubatorIdLen];
  std::memset(unknown, 0x99, sizeof(unknown));
  CHECK(w.master->requestConfig(unknown, AssignOp::Join, req) == MasterCore::ConfigStart::NotFound);
  CHECK(w.master->requestConfig(idC.id, AssignOp::Leave, req) == MasterCore::ConfigStart::NotMember);

  // 7. Retrait d'une couveuse presente.
  CHECK(w.master->requestConfig(idB.id, AssignOp::Leave, req) == MasterCore::ConfigStart::Started);
  CHECK(waitConfig(w, req, result) == MasterCore::ConfigState::Succeeded);
  CHECK(!B.config.assigned && !B.core->assigned() && !isMember(w, B.mac));
  w.run(10000);
  CHECK(!B.core->hasMaster());

  // 8. Retrait d'une couveuse en panne : local, puis liberation a son retour.
  A.powered = false;
  w.run(20000);
  CHECK(w.master->requestConfig(idA.id, AssignOp::Leave, req) == MasterCore::ConfigStart::Done);
  CHECK(!isMember(w, A.mac));
  CHECK(A.config.assigned);  // elle ne le sait pas encore
  A.boot(w.net, w.timing);
  A.powered = true;
  w.run(20000);
  CHECK(!A.config.assigned && !A.core->assigned());

  // 9. Redemarrage du MASTER : les associations sont restaurees.
  CHECK(w.master->requestConfig(idB.id, AssignOp::Join, req) == MasterCore::ConfigStart::Started);
  CHECK(waitConfig(w, req, result) == MasterCore::ConfigState::Succeeded);
  w.bootMaster();
  CHECK(isMember(w, B.mac));
  for (size_t i = 0; i < w.master->nodeCapacity(); i++) {
    if (w.master->node(i).mac == B.mac) CHECK(!w.master->nodeOnline(i));  // pas encore entendue
  }
  w.run(20000);
  bool bOnline = false;
  for (size_t i = 0; i < w.master->nodeCapacity(); i++)
    bOnline |= w.master->node(i).mac == B.mac && w.master->nodeOnline(i);
  CHECK(bOnline);
  CHECK(B.core->hasMaster());

  // 10. Promotion : C deviendra MASTER (role persiste, redemarrage par l'ESP32).
  CHECK(w.master->requestConfig(idC.id, AssignOp::BecomeMaster, req) == MasterCore::ConfigStart::Started);
  CHECK(waitConfig(w, req, result) == MasterCore::ConfigState::Succeeded);
  CHECK(C.config.masterRole);

  // 11. Ordre forge : identifiant different de celui du module joint.
  {
    uint8_t payload[kMeshMaxPayload], frame[kMeshMaxFrame];
    AssignPayload forged = {};
    forged.requestId = 77;
    forged.op = AssignOp::Leave;
    std::memcpy(forged.targetId, idA.id, kIncubatorIdLen);  // vise A, envoye a B
    std::memcpy(forged.masterId, identityFor(w.masterMac, "").id, kIncubatorIdLen);
    const FrameHeader h = {MsgType::Assign, 0xB0000002u, 0xA0000000u + B.mac.b[5] * 256 + B.boots, 999999};
    const size_t n = encodeFrame(KEY, h, payload, encodeAssign(forged, payload), w.masterMac, B.mac, frame);
    const int writes = B.config.writes;
    B.core->onFrame(w.masterMac, B.mac, frame, n);
    CHECK_EQ(B.config.writes, writes);
    CHECK(B.core->assigned());
  }
}

// Deux MASTER de la meme installation : reorganisation sans saisie de MAC.
static void testTwoMasters() {
  std::printf("Deux MASTER d'une meme installation : changement de MASTER d'une couveuse\n");
  g_now = 0;
  MeshTiming timing;
  SimNet net;
  net.loss = 0.1;
  SimClock c1, c2, cs;
  c1.valid = c2.valid = true;
  FakeIncubator i1, i2, is;
  i1.clock = &c1;
  i2.clock = &c2;
  is.clock = &cs;
  SimTransport t1, t2, ts;
  t1.net = t2.net = ts.net = &net;
  t1.self = mac(0x61);
  t2.self = mac(0x62);
  ts.self = mac(0x63);
  MemStorage f1(RecordRing::fileSize(100, kCompactReadingLen)), f2(f1.data.size()), fs(f1.data.size());
  RecordRing j1, j2, js;
  j1.begin(&f1, 100, kCompactReadingLen, 1);
  j2.begin(&f2, 100, kCompactReadingLen, 2);
  js.begin(&fs, 100, kCompactReadingLen, 3);
  MemConfig k1, k2, ks;
  MasterCore m1(KEY, t1.self, 11, t1, c1, i1, j1, timing);
  MasterCore m2(KEY, t2.self, 22, t2, c2, i2, j2, timing);
  SlaveCore slave(KEY, ts.self, 33, "0.6.0", ts, cs, is, js, is, timing);
  m1.setIdentity(identityFor(t1.self, "Batiment A"));
  m2.setIdentity(identityFor(t2.self, "Batiment B"));
  m1.setConfig(&k1);
  m2.setConfig(&k2);
  slave.setIdentity(identityFor(ts.self, "Couveuse 3"));
  slave.setConfig(&ks);
  auto run = [&](int steps) {
    for (int step = 0; step < steps; step++) {
      g_now += 50;
      m1.tick();
      m2.tick();
      slave.tick();
      std::vector<Frame> frames;
      frames.swap(net.queue);
      for (auto& f : frames) {
        if (chance(net.loss)) continue;
        if (f.src != t1.self && (f.dst.isBroadcast() || f.dst == t1.self)) m1.onFrame(f.src, f.dst, f.bytes.data(), f.bytes.size());
        if (f.src != t2.self && (f.dst.isBroadcast() || f.dst == t2.self)) m2.onFrame(f.src, f.dst, f.bytes.data(), f.bytes.size());
        if (f.src != ts.self && (f.dst.isBroadcast() || f.dst == ts.self)) slave.onFrame(f.src, f.dst, f.bytes.data(), f.bytes.size());
      }
    }
  };
  auto wait = [&](MasterCore& m, uint32_t request, AssignResult& result) {
    MasterCore::ConfigState state = MasterCore::ConfigState::Pending;
    AssignOp op;
    for (int i = 0; i < 400 && state == MasterCore::ConfigState::Pending; i++) {
      run(1);
      m.configStatus(request, state, result, op);
    }
    return state;
  };
  run(200);
  // Chaque MASTER voit l'autre comme MASTER (non associable).
  const Identity idS = identityFor(ts.self, ""), id2 = identityFor(t2.self, "");
  uint32_t req = 0;
  AssignResult result;
  CHECK(m1.requestConfig(id2.id, AssignOp::Join, req) == MasterCore::ConfigStart::IsMaster);
  CHECK(m1.requestConfig(idS.id, AssignOp::Join, req) == MasterCore::ConfigStart::Started);
  CHECK(wait(m1, req, result) == MasterCore::ConfigState::Succeeded);
  CHECK(slave.assigned() && ks.master == t1.self);
  CHECK_EQ(k1.members.size(), 1);
  run(200);
  CHECK(slave.hasMaster() && slave.master() == t1.self);

  // Un autre MASTER ne peut ni la promouvoir ni la retirer...
  CHECK(m2.requestConfig(idS.id, AssignOp::BecomeMaster, req) == MasterCore::ConfigStart::Started);
  CHECK(wait(m2, req, result) == MasterCore::ConfigState::Failed && result == AssignResult::Refused);
  CHECK(!ks.masterRole);
  // ...mais l'utilisateur peut la rattacher explicitement a un autre MASTER.
  CHECK(m2.requestConfig(idS.id, AssignOp::Join, req) == MasterCore::ConfigStart::Started);
  CHECK(wait(m2, req, result) == MasterCore::ConfigState::Succeeded);
  CHECK(ks.master == t2.self && idEqual(ks.masterId, id2.id) && ks.masterName == "Batiment B");
  run(300);
  CHECK(slave.hasMaster() && slave.master() == t2.self);
  CHECK_EQ(k1.members.size(), 0);  // l'ancien MASTER la retire de lui-meme
  CHECK_EQ(k2.members.size(), 1);
  CHECK(m1.requestConfig(idS.id, AssignOp::Leave, req) == MasterCore::ConfigStart::NotMember);
}

int main() {
  if (const char* seed = std::getenv("SEED")) g_rng.seed((unsigned)std::strtoul(seed, nullptr, 10));
  for (size_t i = 0; i < kMeshKeyLen; i++) {
    KEY[i] = (uint8_t)(i * 7 + 1);
    OTHER_KEY[i] = (uint8_t)(i * 13 + 5);
  }
  testSha256();
  testProtocol();
  testRecordRing();
  testSimulation();
  testSlavePollOnly();
  testSyncJson();
  testFanModeJson();
  testIndependentMasters();
  testOrganisation();
  testRequestedMaster();
  testTwoMasters();
  std::printf("\n%d verifications, %d echec(s)\n", g_checks, g_failures);
  return g_failures == 0 ? 0 : 1;
}
