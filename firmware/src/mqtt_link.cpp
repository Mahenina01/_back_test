#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/task.h>
#include "mqtt_link.h"
#include "control.h"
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

namespace MqttLink {

// Doivent rester identiques a software/src/context/MqttContext.jsx.
static constexpr char STATUS_TOPIC[] = "esp32-devkit-v1/status";
static constexpr char DEBUG_LED_COMMAND_TOPIC[] = "esp32-devkit-v1/commands/debug-led";
static constexpr char DEBUG_LED_STATE_TOPIC[] = "esp32-devkit-v1/state/debug-led";

static constexpr unsigned long RECONNECT_INTERVAL_MS = 5000;
static constexpr uint32_t TLS_HANDSHAKE_TIMEOUT_S = 10;  // defaut du framework : 120 s
static constexpr uint32_t TCP_TIMEOUT_S = 5;             // defaut du framework : 30 s
static constexpr size_t COMMAND_ID_SIZE = 37;            // UUID + '\0'

struct LedCommand {
  char id[COMMAND_ID_SIZE];
  bool on;
};

struct LedAck {
  char id[COMMAND_ID_SIZE];
  bool success;
  bool ledOn;
};

static WiFiClientSecure tlsClient;
static PubSubClient mqtt(tlsClient);
static QueueHandle_t commandQueue = nullptr;  // tache MQTT -> boucle principale
static QueueHandle_t ackQueue = nullptr;      // boucle principale -> tache MQTT
static int publishedLedState = -1;            // -1 : etat jamais publie sur cette session

static bool configurationIsComplete() {
  return MQTT_HOST[0] != '\0' && MQTT_USERNAME[0] != '\0' &&
         MQTT_PASSWORD[0] != '\0' && MQTT_ROOT_CA[0] != '\0';
}

// Appelee uniquement depuis la tache MQTT (PubSubClient n'est pas thread-safe).
static bool publishLedState(const char* commandId, bool success, bool ledOn) {
  StaticJsonDocument<128> document;
  if (commandId && commandId[0]) document["command_id"] = commandId;
  document["state"] = ledOn ? "on" : "off";
  document["success"] = success;
  char payload[128];
  const size_t length = serializeJson(document, payload, sizeof(payload));
  if (!mqtt.publish(DEBUG_LED_STATE_TOPIC, reinterpret_cast<const uint8_t*>(payload), length, true)) {
    Serial.println("MQTT: publication de l'etat de la LED echouee.");
    return false;
  }
  publishedLedState = ledOn ? 1 : 0;
  return true;
}

// Execute dans la tache MQTT (depuis mqtt.loop()).
static void onMessage(char* topic, byte* payload, unsigned int length) {
  if (strcmp(topic, DEBUG_LED_COMMAND_TOPIC) != 0) return;
  if (length == 0 || length > 128) {
    Serial.println("MQTT: commande LED ignoree (taille invalide).");
    return;
  }

  StaticJsonDocument<192> document;
  if (deserializeJson(document, payload, length)) {
    Serial.println("MQTT: commande LED ignoree (JSON invalide).");
    return;
  }
  const char* commandId = document["command_id"] | "";
  const char* state = document["state"] | "";
  if (!commandId[0] || strlen(commandId) >= COMMAND_ID_SIZE) {
    Serial.println("MQTT: commande LED ignoree (command_id invalide).");
    return;
  }
  const bool on = strcmp(state, "on") == 0;
  if (!on && strcmp(state, "off") != 0) {
    // Le client attend une reponse : on refuse explicitement plutot que d'ignorer.
    publishLedState(commandId, false, Control::ledOn);
    return;
  }

  LedCommand command = {};
  strlcpy(command.id, commandId, sizeof(command.id));
  command.on = on;
  if (xQueueSend(commandQueue, &command, 0) != pdTRUE) {
    Serial.println("MQTT: file des commandes LED pleine.");
    publishLedState(commandId, false, Control::ledOn);
  }
}

static bool connectBroker() {
  const uint64_t chipId = ESP.getEfuseMac();
  char clientId[32];
  snprintf(clientId, sizeof(clientId), "esp32-%04X%08lX",
           static_cast<unsigned>(chipId >> 32) & 0xFFFFu, static_cast<unsigned long>(chipId & 0xFFFFFFFFu));

  if (!mqtt.connect(clientId, MQTT_USERNAME, MQTT_PASSWORD, STATUS_TOPIC, 1, true, "offline")) {
    return false;
  }
  if (!mqtt.subscribe(DEBUG_LED_COMMAND_TOPIC, 1)) {
    Serial.println("MQTT: abonnement a la commande LED echoue.");
    mqtt.disconnect();
    return false;
  }
  if (!mqtt.publish(STATUS_TOPIC, "online", true)) {
    Serial.println("MQTT: publication du statut 'online' echouee.");
  }
  publishedLedState = -1;
  publishLedState(nullptr, true, Control::ledOn);
  Serial.println("MQTT: connecte au broker.");
  return true;
}

static void mqttTask(void*) {
  unsigned long lastAttempt = 0;
  bool firstAttempt = true;
  for (;;) {
    if (WiFi.status() == WL_CONNECTED) {
      if (!mqtt.connected()) {
        const unsigned long now = millis();
        if (firstAttempt || now - lastAttempt >= RECONNECT_INTERVAL_MS) {
          firstAttempt = false;
          lastAttempt = now;
          if (!connectBroker()) {
            Serial.printf("MQTT: connexion echouee (code %d).\n", mqtt.state());
          }
        }
      } else {
        mqtt.loop();

        LedAck ack;
        while (mqtt.connected() && xQueueReceive(ackQueue, &ack, 0) == pdTRUE) {
          publishLedState(ack.id, ack.success, ack.ledOn);
        }

        // L'etat peut aussi changer via l'API cloud ou la page locale :
        // on republie pour que l'etat retenu sur le broker reste exact.
        const int ledNow = Control::ledOn ? 1 : 0;
        if (mqtt.connected() && ledNow != publishedLedState) {
          publishLedState(nullptr, true, ledNow == 1);
        }
      }
    }
    vTaskDelay(pdMS_TO_TICKS(20));
  }
}

void begin() {
  if (!configurationIsComplete()) {
    Serial.println("MQTT: configuration manquante; supervision distante de la LED desactivee.");
    return;
  }

  commandQueue = xQueueCreate(4, sizeof(LedCommand));
  ackQueue = xQueueCreate(4, sizeof(LedAck));
  if (!commandQueue || !ackQueue) {
    if (commandQueue) vQueueDelete(commandQueue);
    if (ackQueue) vQueueDelete(ackQueue);
    commandQueue = ackQueue = nullptr;
    Serial.println("MQTT: impossible de creer les files.");
    return;
  }

  tlsClient.setCACert(MQTT_ROOT_CA);
  tlsClient.setHandshakeTimeout(TLS_HANDSHAKE_TIMEOUT_S);
  tlsClient.setTimeout(TCP_TIMEOUT_S);
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMessage);
  mqtt.setSocketTimeout(2);

  if (xTaskCreatePinnedToCore(mqttTask, "mqtt-link", 8192, nullptr, 1, nullptr, 0) != pdPASS) {
    vQueueDelete(commandQueue);
    vQueueDelete(ackQueue);
    commandQueue = ackQueue = nullptr;
    Serial.println("MQTT: impossible de demarrer la tache reseau.");
  }
}

void update() {
  if (!commandQueue || !ackQueue) return;
  LedCommand command;
  while (xQueueReceive(commandQueue, &command, 0) == pdTRUE) {
    LedAck ack = {};
    strlcpy(ack.id, command.id, sizeof(ack.id));
    ack.success = Control::setDebugLed(command.on);
    ack.ledOn = Control::ledOn;
    if (xQueueSend(ackQueue, &ack, 0) != pdTRUE) {
      Serial.println("MQTT: file des accuses LED pleine.");
    }
  }
}

}  // namespace MqttLink
