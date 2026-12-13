#include "sync_json.h"

#include <stdarg.h>
#include <stdio.h>
#include <string.h>

namespace core {

JsonOut::JsonOut(char* buffer, size_t size) : buffer_(buffer), size_(size) {
  if (size_) buffer_[0] = '\0';
}

void JsonOut::put(const char* fmt, ...) {
  if (overflow_ || len_ >= size_) {
    overflow_ = true;
    return;
  }
  va_list args;
  va_start(args, fmt);
  const int n = vsnprintf(buffer_ + len_, size_ - len_, fmt, args);
  va_end(args);
  if (n < 0 || (size_t)n >= size_ - len_) {
    buffer_[len_] = '\0';
    overflow_ = true;
    return;
  }
  len_ += (size_t)n;
}

void JsonOut::rewind(size_t mark) {
  len_ = mark;
  if (size_) buffer_[len_] = '\0';
  overflow_ = false;
}

size_t readingFields(const CompactReading& r, char* out, size_t size, bool compact) {
  const uint32_t f = r.flags;
  const bool fault = (f & RF_SENSOR_FAULT) || r.tempC100 == kInvalidTemp || r.humC10 == kInvalidHum;
  JsonOut json(out, size);
  if (fault) {
    json.put("\"temperature\":null,\"humidity\":null,\"sensor_fault\":true");
  } else {
    json.put("\"temperature\":%.2f,\"humidity\":%.1f,\"sensor_fault\":false", r.tempC100 / 100.0, r.humC10 / 10.0);
  }
  json.put(",\"heating_pwm\":%u,\"target_temperature\":%.2f,\"target_humidity\":%u", (unsigned)r.pwm,
           r.targetTempC100 / 100.0, (unsigned)r.targetHum);
  static const struct {
    uint32_t bit;
    const char* name;
  } BOOLS[] = {
      {RF_HEATER, "heater_on"},           {RF_FAN, "mixing_fan_on"},
      {RF_HUMIDIFIER, "humidifier_on"},   {RF_PUMP, "pump_on"},
      {RF_LED, "debug_led_on"},           {RF_WATER_LOW, "water_level_low"},
      {RF_WATER_EMPTY, "water_level_empty"}, {RF_MOTOR_RUNNING, "motor_running"},
      {RF_MOTOR_FAULT, "motor_fault"},    {RF_TEMP_HIGH, "temp_high_alarm"},
      {RF_TEMP_LOW, "temp_low_alarm"},    {RF_TURN_AUTO, "turn_auto"},
      {RF_PHASE_AUTO, "phase_auto"},      {RF_ENDSTOP_LEFT, "motor_endstop_left"},
      {RF_ENDSTOP_RIGHT, "motor_endstop_right"},
  };
  for (const auto& b : BOOLS) {
    const bool on = (f & b.bit) != 0;
    if (compact && !on) continue;
    json.put(",\"%s\":%s", b.name, on ? "true" : "false");
  }
  json.put(",\"turn_interval_h\":%u,\"phase\":%u,\"incubation_day\":%u", (unsigned)r.turnIntervalH,
           (unsigned)r.phase, (unsigned)r.day);
  // Mode du ventilateur : 0 automatique, 1 marche forcée, 2 arrêt forcé.
  const unsigned fanMode = (f & RF_FAN_FORCE_ON) ? 1u : (f & RF_FAN_FORCE_OFF) ? 2u : 0u;
  if (!compact || fanMode) json.put(",\"fan_mode\":%u", fanMode);
  if (r.nextTurnS >= 0) json.put(",\"next_turn_s\":%ld", (long)r.nextTurnS);
  else if (!compact) json.put(",\"next_turn_s\":null");
  if (!compact) json.put(",\"device_time\":%lu", (unsigned long)r.epoch);
  return json.overflow() ? 0 : json.length();
}

SyncBodyResult buildSyncBody(MasterCore& master, const MacAddr& self, const CompactReading& ownLive,
                             const char* fwVersion, size_t maxRecords, MasterCore::UploadPlan& plan, char* buffer,
                             size_t size, int wifiRssi) {
  SyncBodyResult result;
  JsonOut out(buffer, size);
  char hex[13];
  char fields[720];
  char uuid[37];
  self.toHex(hex);
  out.put("{\"fw_version\":\"%s\",\"nodes\":[", fwVersion);
  readingFields(ownLive, fields, sizeof(fields));
  if (wifiRssi < 0 && wifiRssi >= -127) {
    const size_t used = strlen(fields);
    snprintf(fields + used, sizeof(fields) - used, ",\"wifi_rssi\":%d", wifiRssi);
  }
  // "id" : CLOUD_INCUBATOR_ID de la couveuse (identifiant metier) ; "hw" reste
  // l'adresse interne d'acheminement. Noms valides par validName (sans " ni \\).
  bytesToUuid(master.identity().id, uuid);
  out.put("{\"hw\":\"%s\",\"id\":\"%s\",\"name\":\"%s\",\"role\":\"master\",\"online\":true,\"last_seen_s\":0,"
          "\"live\":{%s}}",
          hex, uuid, master.identity().name, fields);
  for (size_t i = 0; i < master.nodeCapacity(); i++) {
    const MasterCore::Node& node = master.node(i);
    if (!node.used) continue;
    node.mac.toHex(hex);
    bytesToUuid(node.id, uuid);
    const bool online = master.nodeOnline(i);
    out.put(",{\"hw\":\"%s\",\"id\":\"%s\",\"name\":\"%s\",\"role\":\"slave\",\"online\":%s,\"last_seen_s\":%lu", hex,
            uuid, node.name, online ? "true" : "false", (unsigned long)(master.nodeAgeMs(i) / 1000));
    if (node.hasLive) {
      out.put(",\"fw_version\":\"%s\"", node.live.fw);
      if (online && readingFields(node.live.reading, fields, sizeof(fields))) out.put(",\"live\":{%s}", fields);
    }
    out.put("}");
  }
  out.put("],\"records\":[");

  // Nombre d'enregistrements selon la place restante : la requete ne deborde
  // jamais, donc chaque cycle fait progresser le rattrapage.
  const size_t room = size > out.length() + kUpdatesReserve ? size - out.length() - kUpdatesReserve : 0;
  result.recordLimit = room / kRecordMaxJson < maxRecords ? room / kRecordMaxJson : maxRecords;
  bool truncated = false;
  master.collect(
      plan, result.recordLimit,
      [&](const MacAddr& mac, uint32_t journalId, const JournalRecord& record) {
        if (truncated) return;
        const size_t mark = out.mark();
        mac.toHex(hex);
        readingFields(record.reading, fields, sizeof(fields), true);
        out.put("%s{\"hw\":\"%s\",\"j\":%lu,\"s\":%lu,\"t\":%lu,\"tv\":%s,%s}", result.records ? "," : "", hex,
                (unsigned long)journalId, (unsigned long)record.seq, (unsigned long)record.reading.epoch,
                (record.reading.flags & RF_TIME_VALID) ? "true" : "false", fields);
        if (out.overflow()) {
          out.rewind(mark);
          truncated = true;
        } else {
          result.records++;
        }
      },
      [&](const uint8_t*, CmdResult, uint8_t) {});
  out.put("],\"updates\":[");
  for (size_t i = 0; i < plan.updateCount; i++) {
    char id[37];
    bytesToUuid(plan.updates[i].id, id);
    CmdResult status = CmdResult::None;
    uint8_t detail = 0;
    master.commandStatus(plan.updates[i].id, status, detail);
    out.put("%s{\"id\":\"%s\",\"status\":\"%s\"", i ? "," : "", id, cmdResultApiName(plan.updates[i].status));
    if (detail) out.put(",\"detail\":\"%s\"", cmdDetailText(detail));
    out.put("}");
  }
  out.put("]}");
  result.ok = !truncated && !out.overflow();
  if (!result.ok) {
    // Rien ne sera accuse : tout sera renvoye au prochain cycle.
    plan.itemCount = 0;
    plan.hasOwn = false;
    plan.updateCount = 0;
  }
  return result;
}

}  // namespace core
