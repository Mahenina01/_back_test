#include <Arduino.h>
#include <esp_system.h>
#include <WiFi.h>
#include "config.h"
#include "profile.h"
#include "settings.h"
#include "sensors.h"
#include "control.h"
#include "turner.h"
#include "alarms.h"
#include "ui.h"
#include "net.h"
#include "core.h"
#include "wifi_config.h"
#include "mqtt_link.h"
#include "identity.h"
#include "mesh_link.h"
#include "gateway_link.h"

// --- Diagnostic Wi-Fi : explique pourquoi l'ESP32 ne rejoint pas le point d'accès ---
static const char* wifiReasonText(uint8_t r) {
  switch (r) {
    case 201: return "reseau introuvable (nom faux, trop loin, ou point d'acces en 5 GHz)";
    case 202: return "authentification refusee (mot de passe ?)";
    case 15:
    case 204: return "echange de cles refuse (mot de passe ou WPA3 ?)";
    case 205: return "connexion echouee";
    case 200: return "signal perdu (hotspot coupe ou trop faible)";
    case 8:   return "le point d'acces a coupe la liaison";
    case 2:   return "authentification expiree";
    default:  return "autre raison";
  }
}

static void onWifiEvent(WiFiEvent_t event, WiFiEventInfo_t info) {
  if (event == ARDUINO_EVENT_WIFI_STA_CONNECTED) {
    Serial.printf("Wi-Fi: associe sur le canal %u\n", info.wifi_sta_connected.channel);
  } else if (event == ARDUINO_EVENT_WIFI_STA_DISCONNECTED) {
    Serial.printf("Wi-Fi: deconnecte, raison %u - %s\n",
                  info.wifi_sta_disconnected.reason, wifiReasonText(info.wifi_sta_disconnected.reason));
  }
}

static void wifiWatch();

void setup() {
  Serial.begin(115200);

  settingsBegin();
  Profiles::begin();
  Identity::begin();
  WifiConfig::begin();
  Sensors::begin();
  Control::begin();
  Turner::begin();
  Alarms::begin();
  Ui::begin();
  Core::wdtBegin();
  Serial.printf("Couveuse v%s (%s) demarree - cause du demarrage : %d (1 alimentation, 3 logiciel, 4 plantage, "
                "5-7 chien de garde, 9 baisse de tension)\n", FW_VERSION, Identity::roleName(), (int)esp_reset_reason());

  // La regulation ci-dessus ne depend d'aucun reseau. Le reseau est demarre
  // ensuite ; une panne radio ou Internet ne peut qu'empecher la remontee.
  WiFi.persistent(false);
  WiFi.onEvent(onWifiEvent);
  WiFi.mode(S.apEnabled ? WIFI_AP_STA : WIFI_STA);
  WiFi.setSleep(false);  // ESP-NOW et point d'acces : radio toujours active
  MeshLink::begin();
  Net::begin();
  if (Identity::isMaster()) {
    WiFi.setAutoReconnect(true);
    if (WifiConfig::configured()) {
      WifiConfig::connect();
      Serial.println("Connexion au Wi-Fi...");
    } else {
      Serial.println("Wi-Fi: configurez le reseau depuis le menu tactile.");
    }
    // Une seule connexion HTTPS tient en memoire (~35 Ko chacune) : la
    // synchronisation avec le serveur passe avant MQTT (LED de diagnostic, qui
    // reste pilotable par le serveur via le MASTER).
    if (GatewayLink::begin()) {
      Serial.println("MQTT: desactive, memoire reservee a la synchronisation avec le serveur.");
    } else {
      MqttLink::begin();
    }
  } else {
    // SLAVE : jamais de Wi-Fi Internet. Le canal suit celui du MASTER.
    WiFi.setAutoReconnect(false);
    WiFi.disconnect(false, false);
  }
}

void loop() {
  Sensors::update();
  Control::update();
  Turner::update();
  Alarms::update();
  Ui::update();
  Net::update();
  MeshLink::update();
  if (Identity::isMaster()) {
    MqttLink::update();
    wifiWatch();
  }

  Core::wdtFeed();
  delay(1);
}

// MASTER : surveillance et reconnexion du Wi-Fi Internet.
static void wifiWatch() {
  static unsigned long lastJoinTry = 0;
  static bool hadWifiConfiguration = false;
  if (WifiConfig::configured()) {
    if (!hadWifiConfiguration) {
      hadWifiConfiguration = true;
      lastJoinTry = millis();
    }
    const wl_status_t wifiStatus = WiFi.status();
    static int lastWifiStatus = -1;
    if (static_cast<int>(wifiStatus) != lastWifiStatus) {
      lastWifiStatus = static_cast<int>(wifiStatus);
      if (wifiStatus == WL_CONNECTED) {
        Serial.printf("Wi-Fi connecte. Adresse IP: %s\n", WiFi.localIP().toString().c_str());
      } else {
        Serial.printf("Wi-Fi non connecte (statut %d).\n", lastWifiStatus);
      }
    }

    // Une seule radio : chercher la box balaie les canaux et deconnecte les
    // telephones relies au point d'acces de la couveuse. Tant qu'un appareil y
    // est connecte, on ne cherche plus la box (reprise des qu'il se deconnecte).
    // Passage en ligne demande depuis l'application : l'essai n'est pas suspendu.
    const bool apInUse = WiFi.softAPgetStationNum() > 0 && !Net::onlineTrying();
    static bool pausedForAp = false;
    if (wifiStatus != WL_CONNECTED && apInUse) {
      if (!pausedForAp) {
        pausedForAp = true;
        WiFi.setAutoReconnect(false);
        WiFi.disconnect(false, false);
        Serial.println("Wi-Fi: appareil connecte au point d'acces, recherche de la box suspendue.");
      }
      lastJoinTry = millis();
    } else if (pausedForAp && !apInUse) {
      pausedForAp = false;
      WiFi.setAutoReconnect(true);
      lastJoinTry = 0;  // nouvelle tentative immediate
      Serial.println("Wi-Fi: point d'acces libre, reprise de la recherche de la box.");
    }

    if (wifiStatus != WL_CONNECTED && !apInUse && millis() - lastJoinTry >= 20000UL) {
      lastJoinTry = millis();
      Serial.println("Wi-Fi: nouvelle tentative de connexion...");
      WifiConfig::connect();
    }

  } else {
    hadWifiConfiguration = false;
  }
}