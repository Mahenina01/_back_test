#include <Preferences.h>
#include <WiFi.h>
#include "identity.h"
#include <string.h>

#if __has_include("secrets.h")
#include "secrets.h"
#endif

#if __has_include("cloud_secrets.h")
#include "cloud_secrets.h"
#endif

#ifndef WIFI_SSID
#define WIFI_SSID ""
#endif
#ifndef WIFI_PASSWORD
#define WIFI_PASSWORD ""
#endif
#ifndef CLOUD_WIFI_SSID
#define CLOUD_WIFI_SSID ""
#endif
#ifndef CLOUD_WIFI_PASSWORD
#define CLOUD_WIFI_PASSWORD ""
#endif

namespace WifiConfig {

struct SavedCredentials {
  char ssid[33];
  char password[64];
};

static char activeSsid[33] = {};
static char activePassword[64] = {};

void begin() {
  Preferences preferences;
  if (preferences.begin("wifi", true)) {
    if (preferences.isKey("cfg")) {
      SavedCredentials saved = {};
      const bool valid = preferences.getBytesLength("cfg") == sizeof(saved)
          && preferences.getBytes("cfg", &saved, sizeof(saved)) == sizeof(saved)
          && memchr(saved.ssid, '\0', sizeof(saved.ssid))
          && memchr(saved.password, '\0', sizeof(saved.password))
          && saved.ssid[0] != '\0';
      preferences.end();
      if (valid) {
        strlcpy(activeSsid, saved.ssid, sizeof(activeSsid));
        strlcpy(activePassword, saved.password, sizeof(activePassword));
        return;
      }
      Serial.println("Wi-Fi: configuration NVS invalide; utilisation de la configuration de secours.");
    } else {
      preferences.end();
    }
  } else {
    Serial.println("Wi-Fi: ouverture du stockage NVS impossible; utilisation de la configuration de secours.");
  }

  const char* fallbackSsid = CLOUD_WIFI_SSID;
  const char* fallbackPassword = CLOUD_WIFI_PASSWORD;
  if (!fallbackSsid[0] || !fallbackPassword[0]) {
    fallbackSsid = WIFI_SSID;
    fallbackPassword = WIFI_PASSWORD;
  }
  strlcpy(activeSsid, fallbackSsid, sizeof(activeSsid));
  strlcpy(activePassword, fallbackPassword, sizeof(activePassword));
}

bool configured() {
  return activeSsid[0] != '\0';
}

const char* ssid() {
  return activeSsid;
}

const char* password() {
  return activePassword;
}

bool save(const char* networkName, const char* networkPassword) {
  if (!networkName || !networkPassword) return false;
  const size_t ssidLength = strnlen(networkName, sizeof(activeSsid));
  const size_t passwordLength = strnlen(networkPassword, sizeof(activePassword));
  if (ssidLength == 0 || ssidLength >= sizeof(activeSsid)
      || passwordLength >= sizeof(activePassword)
      || (passwordLength > 0 && passwordLength < 8)) {
    return false;
  }

  SavedCredentials saved = {};
  strlcpy(saved.ssid, networkName, sizeof(saved.ssid));
  strlcpy(saved.password, networkPassword, sizeof(saved.password));

  Preferences preferences;
  if (!preferences.begin("wifi", false)) {
    Serial.println("Wi-Fi: ouverture du stockage NVS impossible.");
    return false;
  }
  const size_t written = preferences.putBytes("cfg", &saved, sizeof(saved));
  preferences.end();
  if (written != sizeof(saved)) {
    Serial.println("Wi-Fi: sauvegarde des identifiants incomplete.");
    return false;
  }

  strlcpy(activeSsid, networkName, sizeof(activeSsid));
  strlcpy(activePassword, networkPassword, sizeof(activePassword));
  return true;
}

void connect(bool essai) {
  if (!Identity::isMaster() && !essai) {
    // Un SLAVE ne rejoint jamais le Wi-Fi Internet : sa radio doit rester sur le
    // canal du MASTER (ESP-NOW). Seul le MASTER relaie vers le serveur.
    Serial.println("Wi-Fi: couveuse non MASTER, pas de connexion Internet (configuration enregistree).");
    return;
  }
  const wifi_mode_t mode = WiFi.getMode();
  if (mode == WIFI_OFF) WiFi.mode(WIFI_STA);
  else if (mode == WIFI_AP) WiFi.mode(WIFI_AP_STA);
  WiFi.disconnect(false, false);
  if (essai) WiFi.setAutoReconnect(true);  // un SLAVE l'avait coupee au demarrage
  WiFi.begin(activeSsid, activePassword);
}

}
