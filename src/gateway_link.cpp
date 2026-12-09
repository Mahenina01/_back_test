#include "gateway_link.h"

#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>

#include "core/sync_json.h"
#include "config.h"
#include "identity.h"
#include "mesh_link.h"

#if __has_include("cloud_secrets.h")
#include "cloud_secrets.h"
#endif
#ifndef CLOUD_API_URL
#define CLOUD_API_URL ""
#endif
// Cle PROPRE a ce MASTER, affichee une seule fois a l'activation Cloud de sa
// couveuse (page Equipements). Saisie en local (plateforme OFFLINE / portail)
// ou CLOUD_DEVICE_KEY : voir Identity::cloudKey(). Jamais une cle partagee.
#ifndef CLOUD_ROOT_CA
#define CLOUD_ROOT_CA ""
#endif

namespace GatewayLink {
using namespace core;

static constexpr uint32_t SYNC_MS = 5000;
static constexpr uint32_t BACKLOG_SYNC_MS = 1000;   // rattrapage du journal
static constexpr uint32_t AUTH_ERROR_SYNC_MS = 30000;
static constexpr uint32_t OFFLINE_AFTER_MS = 20000;
static constexpr size_t RECORDS_PER_SYNC = 30;
static constexpr size_t BODY_SIZE = 28 * 1024;
static constexpr uint32_t HTTP_TIMEOUT_MS = 8000;
static constexpr uint32_t TLS_HANDSHAKE_TIMEOUT_S = 10;

static char* body = nullptr;
static MasterCore::UploadPlan plan;

static char deviceKey[129] = "";  // copie figee au demarrage (lue par la tache)

static bool configured() { return CLOUD_API_URL[0] && deviceKey[0]; }
static bool usesTls() { return strncmp(CLOUD_API_URL, "https://", 8) == 0; }

static String syncUrl() {
  String url = String(CLOUD_API_URL);
  while (url.endsWith("/")) url.remove(url.length() - 1);
  return url + "?path=gateway/sync";
}

// Construit la requete (src/core/sync_json.cpp, teste contre le backend).
static SyncBodyResult buildBody() {
  MeshLink::Guard guard;
  return buildSyncBody(MeshLink::master(), MeshLink::self(), MeshLink::ownLive(), FW_VERSION, RECORDS_PER_SYNC, plan,
                       body, BODY_SIZE);
}

static void applyResponse(const String& response, const SyncBodyResult& sent, bool& backlog) {
  DynamicJsonDocument doc(12288);
  const DeserializationError error = deserializeJson(doc, response);
  if (error) {
    Serial.printf("Serveur: reponse illisible (%s)\n", error.c_str());
    return;
  }
  const uint32_t serverTime = doc["server_time"] | 0UL;
  if (serverTime > 1577836800UL) MeshLink::setServerTime(serverTime);

  for (JsonVariant rejected : doc["rejected_nodes"].as<JsonArray>()) {
    Serial.printf("Serveur: module %s refuse (enregistre dans un autre compte)\n", rejected.as<const char*>());
  }

  MeshLink::Guard guard;
  MasterCore& master = MeshLink::master();
  // Le serveur confirme avoir traite exactement ce que nous avons envoye.
  const size_t acked = doc["records_ack"] | (size_t)0;
  if (sent.ok && acked == sent.records) {
    master.uploadSucceeded(plan);
    backlog = sent.records > 0 && sent.records >= sent.recordLimit;
  } else {
    Serial.printf("Serveur: accuse inattendu (%u/%u), renvoi au prochain cycle\n", (unsigned)acked,
                  (unsigned)sent.records);
  }

  for (JsonObject command : doc["commands"].as<JsonArray>()) {
    uint8_t id[kCommandIdLen];
    MacAddr target;
    const char* idText = command["id"] | "";
    const char* hw = command["hw"] | "";
    const char* actuator = command["actuator"] | "";
    const char* action = command["action"] | "";
    const bool poll = command["poll"] | false;
    if (!uuidToBytes(idText, id) || !MacAddr::fromHex(hw, target)) {
      Serial.printf("Serveur: commande mal formee ignoree (%s)\n", idText);
      continue;
    }
    // Inconnue / invalide : enregistree en echec et signalee au serveur.
    const MasterCore::Submit result = master.submit(id, target, actuatorFromName(actuator), action, true, poll);
    if (result == MasterCore::Submit::Full) {
      Serial.println("Serveur: file de commandes pleine, relivraison attendue");
      break;
    }
  }
}

static void syncTask(void*) {
  static WiFiClientSecure tls;
  static WiFiClient plain;
  tls.setCACert(CLOUD_ROOT_CA);
  tls.setHandshakeTimeout(TLS_HANDSHAKE_TIMEOUT_S);
  HTTPClient http;
  http.setReuse(true);  // connexion TLS conservee entre deux synchronisations
  uint32_t lastSuccess = 0;
  uint32_t interval = SYNC_MS;
  const String url = syncUrl();

  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(interval));
    interval = SYNC_MS;
    if (lastSuccess && millis() - lastSuccess > OFFLINE_AFTER_MS) MeshLink::setCloudOnline(false);
    if (WiFi.status() != WL_CONNECTED) {
      MeshLink::setCloudOnline(false);
      continue;
    }

    const SyncBodyResult sent = buildBody();
    if (!sent.ok) {
      Serial.println("Serveur: requete trop volumineuse, envoi annule");
      continue;
    }

    const bool begun = usesTls() ? http.begin(tls, url) : http.begin(plain, url);
    if (!begun) continue;
    char hex[13];
    MeshLink::self().toHex(hex);
    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-Device-Id", hex);
    http.addHeader("X-Device-Key", deviceKey);
    http.addHeader("X-Incubator-Id", Identity::idText());
    http.setConnectTimeout(HTTP_TIMEOUT_MS);
    http.setTimeout(HTTP_TIMEOUT_MS);
    const int status = http.POST(reinterpret_cast<uint8_t*>(body), strlen(body));
    if (status == 200) {
      const String response = http.getString();
      http.end();
      bool backlog = false;
      applyResponse(response, sent, backlog);
      lastSuccess = millis();
      MeshLink::setCloudOnline(true);
      if (backlog) interval = BACKLOG_SYNC_MS;
      continue;
    }
    if (status > 0) {
      Serial.printf("Serveur: synchronisation refusee (HTTP %d) %s\n", status, http.getString().c_str());
    } else {
      Serial.printf("Serveur: injoignable (%s)\n", HTTPClient::errorToString(status).c_str());
    }
    http.end();
    if (status == 409) {
      Serial.println("Serveur: identifiant de couveuse refuse (cle d'une autre couveuse ou doublon).");
      interval = AUTH_ERROR_SYNC_MS;
    }
    if (status == 401) {
      Serial.println("Serveur: cle du MASTER refusee - activez la synchronisation de cette couveuse "
                     "(page Equipements du Cloud) et saisissez sa cle en local.");
      interval = AUTH_ERROR_SYNC_MS;
    }
  }
}

void begin() {
  if (!Identity::isMaster()) return;  // un SLAVE passe par son MASTER
  strlcpy(deviceKey, Identity::cloudKey(), sizeof(deviceKey));
  if (!configured()) {
    Serial.printf("Serveur: synchronisation desactivee (CLOUD_API_URL / cle Cloud). Couveuse %s\n",
                  Identity::idText());
    return;
  }
  if (usesTls() && !CLOUD_ROOT_CA[0]) {
    Serial.println("Serveur: CLOUD_ROOT_CA manquant, HTTPS impossible.");
    return;
  }
  body = static_cast<char*>(malloc(BODY_SIZE));
  if (!body) {
    Serial.println("Serveur: memoire insuffisante pour la synchronisation");
    return;
  }
  if (xTaskCreatePinnedToCore(syncTask, "gateway-sync", 10240, nullptr, 1, nullptr, 0) != pdPASS) {
    Serial.println("Serveur: impossible de demarrer la tache de synchronisation");
    free(body);
    body = nullptr;
    return;
  }
  Serial.printf("Serveur: synchronisation active pour la couveuse %s\n", Identity::idText());
}

}  // namespace GatewayLink

