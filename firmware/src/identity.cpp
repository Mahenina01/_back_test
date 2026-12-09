#include "identity.h"

#include <Preferences.h>
#include <esp_random.h>

#if __has_include("cloud_secrets.h")
#include "cloud_secrets.h"
#endif
#ifndef CLOUD_INCUBATOR_ID
#define CLOUD_INCUBATOR_ID ""
#endif
#ifndef CLOUD_DEVICE_KEY
#define CLOUD_DEVICE_KEY ""
#endif

namespace Identity {

static constexpr const char* NS = "ident";
static constexpr uint8_t ROLE_MASTER = 1;
static constexpr uint8_t ROLE_SLAVE = 2;

// Role choisi a l'installation (assistant de l'application, portail) :
// 0 tant que la couveuse n'est pas configuree.
static uint8_t roleValue = 0;
static uint8_t idBytes[core::kIncubatorIdLen] = {};
static char idString[37] = "";
static const char* source = "genere";
static char nameString[core::kMaxNameLen + 1] = "";
static char cloudKeyString[129] = "";
static bool cloudKeyLocal = false;
static bool restartNeeded = false;

static void lower(char* s) {
  for (; *s; s++) *s = (char)tolower((unsigned char)*s);
}

static void randomId(uint8_t out[core::kIncubatorIdLen]) {
  for (size_t i = 0; i < core::kIncubatorIdLen; i += 4) {
    const uint32_t r = esp_random();
    memcpy(out + i, &r, 4);
  }
  out[6] = (out[6] & 0x0F) | 0x40;  // version 4
  out[8] = (out[8] & 0x3F) | 0x80;  // variante RFC 4122
}

static bool parseId(const char* text, uint8_t out[core::kIncubatorIdLen]) {
  if (!text || strlen(text) != 36 || !core::uuidToBytes(text, out)) return false;
  uint8_t acc = 0;
  for (size_t i = 0; i < core::kIncubatorIdLen; i++) acc |= out[i];
  return acc != 0;
}

void begin() {
  Preferences pr;
  char stored[40] = "";
  uint8_t role = 0;
  if (pr.begin(NS, true)) {
    pr.getString("id", stored, sizeof(stored));
    pr.getString("name", nameString, sizeof(nameString));
    pr.getString("ckey", cloudKeyString, sizeof(cloudKeyString));
    role = pr.getUChar("role", 0);
    pr.end();
  }
  if (role == ROLE_MASTER || role == ROLE_SLAVE) roleValue = role;

  if (parseId(stored, idBytes)) {
    source = "local";
  } else if (parseId(CLOUD_INCUBATOR_ID, idBytes)) {
    source = "firmware";
  } else {
    // Couveuse jamais identifiee : identifiant unique genere une fois pour toutes.
    randomId(idBytes);
    source = "genere";
    core::bytesToUuid(idBytes, stored);
    if (pr.begin(NS, false)) {
      pr.putString("id", stored);
      pr.end();
    }
  }
  core::bytesToUuid(idBytes, idString);
  lower(idString);
  if (!nameString[0] || !core::validName(nameString)) {
    snprintf(nameString, sizeof(nameString), "Couveuse %.4s", idString);
  }
  cloudKeyLocal = cloudKeyString[0] != 0;
  Serial.printf("Identite: %s (%s, %s) role %s\n", nameString, idString, source, roleName());
}

bool configured() { return roleValue != 0; }
bool isMaster() { return roleValue == ROLE_MASTER; }
const char* roleName() {
  return roleValue == ROLE_MASTER ? "master" : roleValue == ROLE_SLAVE ? "slave" : "unconfigured";
}
const uint8_t* id() { return idBytes; }
const char* idText() { return idString; }
const char* idSource() { return source; }
const char* name() { return nameString; }
bool pendingRestart() { return restartNeeded; }

const char* setName(const char* value) {
  char trimmed[core::kMaxNameLen + 2] = "";
  strlcpy(trimmed, value ? value : "", sizeof(trimmed));
  size_t len = strlen(trimmed);
  while (len && trimmed[len - 1] == ' ') trimmed[--len] = '\0';
  if (len < 2 || !core::validName(trimmed)) return "nom invalide (2 a 24 caracteres, sans guillemet)";
  Preferences pr;
  if (!pr.begin(NS, false)) return "stockage NVS indisponible";
  const bool ok = pr.putString("name", trimmed) > 0;
  pr.end();
  if (!ok) return "ecriture NVS incomplete";
  strlcpy(nameString, trimmed, sizeof(nameString));  // annonce suivante : nouveau nom
  return nullptr;
}

static const char* storeId(const char* text) {
  Preferences pr;
  if (!pr.begin(NS, false)) return "stockage NVS indisponible";
  const bool ok = pr.putString("id", text) > 0;
  pr.end();
  if (!ok) return "ecriture NVS incomplete";
  restartNeeded = true;
  return nullptr;
}

const char* setId(const char* uuid) {
  uint8_t probe[core::kIncubatorIdLen];
  if (!parseId(uuid, probe)) return "CLOUD_INCUBATOR_ID invalide (UUID)";
  char normalized[37];
  core::bytesToUuid(probe, normalized);
  lower(normalized);
  return storeId(normalized);
}

const char* regenerateId() {
  uint8_t fresh[core::kIncubatorIdLen];
  randomId(fresh);
  char text[37];
  core::bytesToUuid(fresh, text);
  lower(text);
  return storeId(text);
}

bool setRole(bool asMaster) {
  Preferences pr;
  if (!pr.begin(NS, false)) return false;
  const bool ok = pr.putUChar("role", asMaster ? ROLE_MASTER : ROLE_SLAVE) == 1;
  pr.end();
  if (ok && roleValue != (asMaster ? ROLE_MASTER : ROLE_SLAVE)) restartNeeded = true;
  return ok;
}

const char* cloudKey() { return cloudKeyLocal ? cloudKeyString : CLOUD_DEVICE_KEY; }
const char* cloudKeySource() {
  if (cloudKeyLocal) return "local";
  return CLOUD_DEVICE_KEY[0] ? "firmware" : "absente";
}

const char* setCloudKey(const char* key) {
  const size_t len = key ? strlen(key) : 0;
  if (len && (len < 20 || len >= sizeof(cloudKeyString))) return "cle Cloud invalide (20 a 128 caracteres)";
  for (size_t i = 0; i < len; i++) {
    const char c = key[i];
    if (!isalnum((unsigned char)c) && c != '-' && c != '_') return "cle Cloud invalide (caracteres autorises : A-Z a-z 0-9 - _)";
  }
  Preferences pr;
  if (!pr.begin(NS, false)) return "stockage NVS indisponible";
  bool ok = true;
  if (len) ok = pr.putString("ckey", key) > 0;
  else pr.remove("ckey");
  pr.end();
  if (!ok) return "ecriture NVS incomplete";
  // Lue par la tache de synchronisation : prise en compte au redemarrage
  // (jamais modifiee pendant qu'une requete l'utilise).
  restartNeeded = true;
  return nullptr;
}

}  // namespace Identity
