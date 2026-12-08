#include "mesh_protocol.h"

#include <string.h>

#include "sha256.h"

namespace core {

// ---- Octets petit-boutistes explicites (independant de l'architecture) ----
static void put16(uint8_t* p, uint16_t v) { p[0] = (uint8_t)v; p[1] = (uint8_t)(v >> 8); }
static void put32(uint8_t* p, uint32_t v) {
  p[0] = (uint8_t)v; p[1] = (uint8_t)(v >> 8); p[2] = (uint8_t)(v >> 16); p[3] = (uint8_t)(v >> 24);
}
static uint16_t get16(const uint8_t* p) { return (uint16_t)(p[0] | (p[1] << 8)); }
static uint32_t get32(const uint8_t* p) {
  return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

bool MacAddr::operator==(const MacAddr& o) const { return memcmp(b, o.b, 6) == 0; }
bool MacAddr::isBroadcast() const {
  for (uint8_t v : b) if (v != 0xFF) return false;
  return true;
}
bool MacAddr::isZero() const {
  for (uint8_t v : b) if (v != 0) return false;
  return true;
}
void MacAddr::toHex(char out[13]) const {
  static const char digits[] = "0123456789ABCDEF";
  for (int i = 0; i < 6; i++) {
    out[i * 2] = digits[b[i] >> 4];
    out[i * 2 + 1] = digits[b[i] & 0x0F];
  }
  out[12] = '\0';
}
static int hexValue(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  return -1;
}
bool MacAddr::fromHex(const char* hex, MacAddr& out) {
  if (!hex) return false;
  int n = 0;
  int high = -1;
  for (const char* c = hex; *c; c++) {
    if (*c == ':' || *c == '-') continue;
    const int v = hexValue(*c);
    if (v < 0 || n >= 6) return false;
    if (high < 0) {
      high = v;
    } else {
      out.b[n++] = (uint8_t)(high << 4 | v);
      high = -1;
    }
  }
  return n == 6 && high < 0;
}
MacAddr MacAddr::broadcast() {
  MacAddr m;
  memset(m.b, 0xFF, 6);
  return m;
}

void encodeReading(const CompactReading& r, uint8_t* out) {
  put32(out, r.epoch);
  put16(out + 4, (uint16_t)r.tempC100);
  put16(out + 6, r.humC10);
  put16(out + 8, (uint16_t)r.targetTempC100);
  out[10] = r.targetHum;
  out[11] = r.pwm;
  put32(out + 12, r.flags);
  out[16] = r.turnIntervalH;
  out[17] = r.phase;
  put16(out + 18, r.day);
  put32(out + 20, (uint32_t)r.nextTurnS);
}

void decodeReading(const uint8_t* in, CompactReading& r) {
  r.epoch = get32(in);
  r.tempC100 = (int16_t)get16(in + 4);
  r.humC10 = get16(in + 6);
  r.targetTempC100 = (int16_t)get16(in + 8);
  r.targetHum = in[10];
  r.pwm = in[11];
  r.flags = get32(in + 12);
  r.turnIntervalH = in[16];
  r.phase = in[17];
  r.day = get16(in + 18);
  r.nextTurnS = (int32_t)get32(in + 20);
}

static void computeTag(const uint8_t key[kMeshKeyLen], const uint8_t* frame, size_t bodyLen,
                       const MacAddr& src, const MacAddr& dst, uint8_t tag[32]) {
  const Fragment parts[] = {{frame, bodyLen}, {src.b, 6}, {dst.b, 6}};
  hmacSha256(key, kMeshKeyLen, parts, 3, tag);
}

size_t encodeFrame(const uint8_t key[kMeshKeyLen], const FrameHeader& h, const uint8_t* payload,
                   size_t payloadLen, const MacAddr& src, const MacAddr& dst, uint8_t* out) {
  if (payloadLen > kMeshMaxPayload) return 0;
  out[0] = kMeshMagic;
  out[1] = kMeshVersion;
  out[2] = (uint8_t)h.type;
  out[3] = 0;
  put32(out + 4, h.senderBoot);
  put32(out + 8, h.echoBoot);
  put32(out + 12, h.seq);
  if (payloadLen) memcpy(out + kMeshHeaderLen, payload, payloadLen);
  const size_t bodyLen = kMeshHeaderLen + payloadLen;
  uint8_t tag[32];
  computeTag(key, out, bodyLen, src, dst, tag);
  memcpy(out + bodyLen, tag, kMeshTagLen);
  return bodyLen + kMeshTagLen;
}

FrameError decodeFrame(const uint8_t key[kMeshKeyLen], const uint8_t* data, size_t len,
                       const MacAddr& src, const MacAddr& dst, FrameHeader& h,
                       const uint8_t*& payload, size_t& payloadLen) {
  if (len < kMeshHeaderLen + kMeshTagLen) return FrameError::TooShort;
  if (len > kMeshMaxFrame) return FrameError::TooLong;
  if (data[0] != kMeshMagic) return FrameError::BadMagic;
  if (data[1] != kMeshVersion) return FrameError::BadVersion;
  const size_t bodyLen = len - kMeshTagLen;
  uint8_t tag[32];
  computeTag(key, data, bodyLen, src, dst, tag);
  if (!constantTimeEqual(tag, data + bodyLen, kMeshTagLen)) return FrameError::BadTag;
  h.type = (MsgType)data[2];
  h.senderBoot = get32(data + 4);
  h.echoBoot = get32(data + 8);
  h.seq = get32(data + 12);
  payload = data + kMeshHeaderLen;
  payloadLen = bodyLen - kMeshHeaderLen;
  return FrameError::Ok;
}

bool acceptFrame(ReplayState& s, const FrameHeader& h, uint32_t myBoot, bool requireEcho) {
  if (requireEcho && h.echoBoot != myBoot) return false;  // trame d'un demarrage precedent
  if (!s.known || h.senderBoot != s.boot) {
    // Premier contact ou redemarrage du pair.
    s.known = true;
    s.boot = h.senderBoot;
    s.lastSeq = h.seq;
    return true;
  }
  if (h.seq <= s.lastSeq) return false;  // doublon ou rejeu
  s.lastSeq = h.seq;
  return true;
}

// Noms identiques aux actionneurs de l'API (server/validation.js).
static const char* const ACTUATOR_NAMES[] = {
  "", "pump", "turning_motor", "mixing_fan", "debug_led", "turn_auto",
  "phase_auto", "turn_interval", "temp_setpoint", "hum_setpoint", "set_time",
};
Actuator actuatorFromName(const char* name) {
  if (!name) return Actuator::Unknown;
  for (uint8_t i = 1; i < sizeof(ACTUATOR_NAMES) / sizeof(ACTUATOR_NAMES[0]); i++) {
    if (strcmp(name, ACTUATOR_NAMES[i]) == 0) return (Actuator)i;
  }
  return Actuator::Unknown;
}
const char* actuatorName(Actuator a) {
  const uint8_t i = (uint8_t)a;
  return i < sizeof(ACTUATOR_NAMES) / sizeof(ACTUATOR_NAMES[0]) ? ACTUATOR_NAMES[i] : "";
}

bool isFinal(CmdResult r) { return r == CmdResult::Succeeded || r == CmdResult::Failed; }
const char* cmdResultApiName(CmdResult r) {
  switch (r) {
    case CmdResult::Received: return "received";
    case CmdResult::Executing: return "executing";
    case CmdResult::Succeeded: return "acknowledged";
    case CmdResult::Failed: return "failed";
    default: return "";
  }
}
const char* cmdDetailText(uint8_t d) {
  switch (d) {
    case CD_UNSUPPORTED: return "Commande non prise en charge";
    case CD_INVALID_VALUE: return "Valeur invalide";
    case CD_BUSY: return "Moteur occupe ou en defaut";
    case CD_PHASE_AUTO: return "Phase automatique active";
    case CD_UNAVAILABLE: return "Equipement absent sur ce module";
    case CD_STORAGE: return "Erreur d'enregistrement";
    case CD_TIMEOUT: return "Delai depasse";
    case CD_FAULT: return "Defaut materiel";
    case CD_UNREACHABLE: return "Module injoignable";
    case CD_LOST: return "Resultat perdu (module redemarre)";
    default: return "";
  }
}

bool uuidToBytes(const char* uuid, uint8_t out[kCommandIdLen]) {
  if (!uuid || strlen(uuid) != 36) return false;
  int n = 0;
  for (int i = 0; i < 36; i++) {
    if (i == 8 || i == 13 || i == 18 || i == 23) {
      if (uuid[i] != '-') return false;
      continue;
    }
    const int hi = hexValue(uuid[i]);
    const int lo = hexValue(uuid[i + 1]);
    if (hi < 0 || lo < 0) return false;
    out[n++] = (uint8_t)(hi << 4 | lo);
    i++;
  }
  return n == 16;
}
void bytesToUuid(const uint8_t in[kCommandIdLen], char out[37]) {
  static const char digits[] = "0123456789abcdef";
  int p = 0;
  for (int i = 0; i < 16; i++) {
    if (i == 4 || i == 6 || i == 8 || i == 10) out[p++] = '-';
    out[p++] = digits[in[i] >> 4];
    out[p++] = digits[in[i] & 0x0F];
  }
  out[36] = '\0';
}

size_t encodeBeacon(const BeaconPayload& p, uint8_t* out) {
  put32(out, p.epoch);
  out[4] = p.timeValid ? 1 : 0;
  out[5] = p.channel;
  out[6] = p.cloudOnline ? 1 : 0;
  return 7;
}
bool decodeBeacon(const uint8_t* in, size_t len, BeaconPayload& p) {
  if (len != 7) return false;
  p.epoch = get32(in);
  p.timeValid = in[4] != 0;
  p.channel = in[5];
  p.cloudOnline = in[6] != 0;
  return p.channel >= 1 && p.channel <= 14;
}

size_t encodeLive(const LivePayload& p, uint8_t* out) {
  encodeReading(p.reading, out);
  put32(out + 24, p.journalId);
  put32(out + 28, p.headSeq);
  put32(out + 32, p.ackedSeq);
  put32(out + 36, p.uptimeS);
  memset(out + 40, 0, 8);
  strncpy(reinterpret_cast<char*>(out + 40), p.fw, 8);
  return 48;
}
bool decodeLive(const uint8_t* in, size_t len, LivePayload& p) {
  if (len != 48) return false;
  decodeReading(in, p.reading);
  p.journalId = get32(in + 24);
  p.headSeq = get32(in + 28);
  p.ackedSeq = get32(in + 32);
  p.uptimeS = get32(in + 36);
  memcpy(p.fw, in + 40, 8);
  p.fw[8] = '\0';
  return p.ackedSeq <= p.headSeq;
}

size_t encodeRecords(const RecordsPayload& p, uint8_t* out) {
  const uint8_t count = p.count > kMaxRecordsPerFrame ? kMaxRecordsPerFrame : p.count;
  put32(out, p.journalId);
  put32(out + 4, p.prevSeq);
  out[8] = p.streamStart ? 1 : 0;
  out[9] = count;
  for (uint8_t i = 0; i < count; i++) {
    put32(out + 10 + i * 28, p.records[i].seq);
    encodeReading(p.records[i].reading, out + 14 + i * 28);
  }
  return 10 + (size_t)count * 28;
}
bool decodeRecords(const uint8_t* in, size_t len, RecordsPayload& p) {
  if (len < 10) return false;
  p.journalId = get32(in);
  p.prevSeq = get32(in + 4);
  p.streamStart = in[8] == 1;
  if (in[8] > 1) return false;
  p.count = in[9];
  if (p.count == 0 || p.count > kMaxRecordsPerFrame || len != 10 + (size_t)p.count * 28) return false;
  for (uint8_t i = 0; i < p.count; i++) {
    p.records[i].seq = get32(in + 10 + i * 28);
    decodeReading(in + 14 + i * 28, p.records[i].reading);
    const uint32_t previous = i == 0 ? p.prevSeq : p.records[i - 1].seq;
    if (i == 0 ? p.records[0].seq <= previous : p.records[i].seq != previous + 1) return false;
  }
  return true;
}

size_t encodeRecordsAck(const RecordsAckPayload& p, uint8_t* out) {
  put32(out, p.journalId);
  put32(out + 4, p.upToSeq);
  return 8;
}
bool decodeRecordsAck(const uint8_t* in, size_t len, RecordsAckPayload& p) {
  if (len != 8) return false;
  p.journalId = get32(in);
  p.upToSeq = get32(in + 4);
  return true;
}

size_t encodeCommand(const CommandPayload& p, uint8_t* out) {
  memcpy(out, p.id, kCommandIdLen);
  out[16] = (uint8_t)((uint8_t)p.actuator | (p.pollOnly ? 0x80 : 0));
  const size_t actionLen = strnlen(p.action, kMaxActionLen);
  out[17] = (uint8_t)actionLen;
  memcpy(out + 18, p.action, actionLen);
  return 18 + actionLen;
}
bool decodeCommand(const uint8_t* in, size_t len, CommandPayload& p) {
  if (len < 18) return false;
  const size_t actionLen = in[17];
  if (actionLen == 0 || actionLen > kMaxActionLen || len != 18 + actionLen) return false;
  memcpy(p.id, in, kCommandIdLen);
  p.actuator = (Actuator)(in[16] & 0x7F);
  p.pollOnly = (in[16] & 0x80) != 0;
  memcpy(p.action, in + 18, actionLen);
  p.action[actionLen] = '\0';
  for (size_t i = 0; i < actionLen; i++) {
    if (p.action[i] < 0x20 || p.action[i] > 0x7E) return false;
  }
  return true;
}

size_t encodeCommandStatus(const CommandStatusPayload& p, uint8_t* out) {
  memcpy(out, p.id, kCommandIdLen);
  out[16] = (uint8_t)p.result;
  out[17] = p.detail;
  return 18;
}
bool decodeCommandStatus(const uint8_t* in, size_t len, CommandStatusPayload& p) {
  if (len != 18) return false;
  memcpy(p.id, in, kCommandIdLen);
  p.result = (CmdResult)in[16];
  p.detail = in[17];
  return p.result >= CmdResult::Received && p.result <= CmdResult::Failed;
}

}  // namespace core
