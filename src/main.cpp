#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include "config.h"
#include "settings.h"
#include "sensors.h"
#include "control.h"
#include "turner.h"
#include "alarms.h"
#include "ui.h"
#include "net.h"
#include "core.h"
#include "wifi_config.h"
#if __has_include("secrets.h")
#include "secrets.h"
#endif

#ifndef MQTT_HOST
#define MQTT_HOST ""
#endif
#ifndef MQTT_PORT
#define MQTT_PORT 8883
#endif
#ifndef MQTT_USERNAME
#define MQTT_USERNAME ""
#endif
#ifndef MQTT_PASSWORD
#define MQTT_PASSWORD ""
#endif
#ifndef MQTT_ROOT_CA
#define MQTT_ROOT_CA ""
#endif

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

constexpr char STATUS_TOPIC[] = "esp32-devkit-v1/status";
constexpr char DEBUG_LED_COMMAND_TOPIC[] = "esp32-devkit-v1/commands/debug-led";
constexpr char DEBUG_LED_STATE_TOPIC[] = "esp32-devkit-v1/state/debug-led";
constexpr unsigned long RECONNECT_INTERVAL_MS = 5000;

WiFiClientSecure tlsClient;
PubSubClient mqtt(tlsClient);
unsigned long lastReconnectAttempt = 0;

void publishDebugLedState(const char* commandId, bool success) {
  StaticJsonDocument<128> document;
  if (commandId && commandId[0]) document["command_id"] = commandId;
  document["state"] = Control::ledOn ? "on" : "off";
  document["success"] = success;
  char payload[128];
  const size_t length = serializeJson(document, payload, sizeof(payload));
  if (!mqtt.publish(DEBUG_LED_STATE_TOPIC, reinterpret_cast<const uint8_t*>(payload), length, true)) {
    Serial.println("Publication MQTT de l'etat de la LED echouee.");
  }
}

void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  if (strcmp(topic, DEBUG_LED_COMMAND_TOPIC) != 0 || length == 0 || length > 128) return;

  StaticJsonDocument<192> document;
  if (deserializeJson(document, payload, length)) return;
  const char* commandId = document["command_id"] | "";
  const char* state = document["state"] | "";
  if (!commandId[0] || strlen(commandId) >= 37
      || (strcmp(state, "on") != 0 && strcmp(state, "off") != 0)) {
    return;
  }

  const bool success = Control::setDebugLed(strcmp(state, "on") == 0);
  publishDebugLedState(commandId, success);
}

bool mqttConfigurationIsComplete() {
  return MQTT_HOST[0] != '\0' &&
         MQTT_USERNAME[0] != '\0' &&
         MQTT_PASSWORD[0] != '\0' &&
         MQTT_ROOT_CA[0] != '\0';
}

bool connectMqtt() {
  const uint64_t chipId = ESP.getEfuseMac();
  char clientId[32];
  snprintf(clientId, sizeof(clientId), "esp32-%04X%08X",
           static_cast<uint16_t>(chipId >> 32),
           static_cast<uint32_t>(chipId));

  if (!mqtt.connect(clientId, MQTT_USERNAME, MQTT_PASSWORD,
                    STATUS_TOPIC, 1, true, "offline")) {
    return false;
  }

  mqtt.publish(STATUS_TOPIC, "online", true);
  if (!mqtt.subscribe(DEBUG_LED_COMMAND_TOPIC, 1)) {
    Serial.println("Abonnement MQTT de la commande LED echoue.");
    mqtt.disconnect();
    return false;
  }
  publishDebugLedState(nullptr, true);
  Serial.println("Connecte au broker MQTT.");
  return true;
}

void setup() {
  Serial.begin(115200);

  settingsBegin();
  WifiConfig::begin();
  Sensors::begin();
  Control::begin();
  Turner::begin();
  Alarms::begin();
  Ui::begin();
  Net::begin();
  Core::wdtBegin();
  Serial.println("Couveuse v" FW_VERSION " demarree");

  if (mqttConfigurationIsComplete()) {
    tlsClient.setCACert(MQTT_ROOT_CA);
    mqtt.setServer(MQTT_HOST, MQTT_PORT);
    mqtt.setCallback(onMqttMessage);
    mqtt.setSocketTimeout(2);
  } else {
    Serial.println("Configuration MQTT manquante : supervision distante desactivee.");
  }

  WiFi.persistent(false);
  WiFi.onEvent(onWifiEvent);
  WiFi.mode(Net::apOn ? WIFI_AP_STA : WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.setSleep(false);
  if (WifiConfig::configured()) {
    WifiConfig::connect();
    Serial.println("Connexion au Wi-Fi...");
  } else {
    Serial.println("Wi-Fi: configurez le reseau depuis le menu tactile.");
  }
}

void loop() {
  Sensors::update();
  Control::update();
  Turner::update();
  Alarms::update();
  Ui::update();
  Net::update();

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

    if (wifiStatus != WL_CONNECTED && millis() - lastJoinTry >= 20000UL) {
      lastJoinTry = millis();
      Serial.println("Wi-Fi: nouvelle tentative de connexion...");
      WifiConfig::connect();
    }

    if (wifiStatus == WL_CONNECTED && mqttConfigurationIsComplete()) {
      if (mqtt.connected()) {
        mqtt.loop();
      } else {
        const unsigned long now = millis();
        if (now - lastReconnectAttempt >= RECONNECT_INTERVAL_MS) {
          lastReconnectAttempt = now;
          Core::wdtPause();
          const bool connected = connectMqtt();
          Core::wdtResume();
          if (!connected) {
            Serial.printf("Connexion MQTT echouee (code %d).\n", mqtt.state());
          }
        }
      }
    }
  } else {
    hadWifiConfiguration = false;
  }

  Core::wdtFeed();
  delay(1);
}