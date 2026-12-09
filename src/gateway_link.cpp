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
// Cle PROPRE a ce MASTER, creee par la couveuse elle-meme (Identity::cloudKey()).
// Une couveuse encore sans compte se presente avec son numero et cette cle ; le
// serveur repond « claimed: false » jusqu'a ce qu'un compte saisisse son numero.
#ifndef CLOUD_ROOT_CA
#define CLOUD_ROOT_CA ""
#endif

namespace GatewayLink {
using namespace core;

static constexpr uint32_t SYNC_MS = 5000;
static constexpr uint32_t BACKLOG_SYNC_MS = 1000;   // rattrapage du journal
static constexpr uint32_t AUTH_ERROR_SYNC_MS = 30000;
static constexpr uint32_t WAITING_SYNC_MS = 10000;  // en attente d'ajout a un compte
static constexpr uint32_t OFFLINE_AFTER_MS = 20000;
static constexpr size_t RECORDS_PER_SYNC = 30;
static constexpr size_t BODY_SIZE = 28 * 1024;
static constexpr uint32_t HTTP_TIMEOUT_MS = 8000;
static constexpr uint32_t TLS_HANDSHAKE_TIMEOUT_S = 10;

static char* body = nullptr;
static MasterCore::UploadPlan plan;

static char deviceKey[129] = "";  // copie figee au demarrage (lue par la tache)
static const char* volatile linkState = "off";  // voir gateway_link.h

static bool configured() { return CLOUD_API_URL[0] && deviceKey[0]; }
static bool usesTls() { return strncmp(CLOUD_API_URL, "https://", 8) == 0; }

static String syncUrl() {
  String url = String(CLOUD_API_URL);
  while (url.endsWith("/")) url.remove(url.length() - 1);
  return url + "?path=gateway/sync";
}

// Construit la requete (src/core/sync_json.cpp, teste contre le backend).
// En attente d'ajout : aucun enregistrement du journal (gardes pour plus tard).
static SyncBodyResult buildBody(size_t maxRecords) {
  MeshLink::Guard guard;
  return buildSyncBody(MeshLink::master(), MeshLink::self(), MeshLink::ownLive(), FW_VERSION, maxRecords, plan,
                       body, BODY_SIZE);
}

// La reponse est lue dans le tampon de la requete (deja envoyee) : aucune
// reservation de 12 Ko a chaque cycle, qui morcelait la memoire et empechait
// ensuite de rouvrir la connexion HTTPS (~35 Ko d'un seul tenant).
struct BodyAllocator {
  void* allocate(size_t size) { return size <= BODY_SIZE ? body : nullptr; }
  void deallocate(void*) {}
  void* reallocate(void* pointer, size_t size) { return size <= BODY_SIZE ? pointer : nullptr; }
};

// false : couveuse pas encore ajoutee a un compte (rien n'est accuse).
static bool applyResponse(const String& response, const SyncBodyResult& sent, bool& backlog) {
  BasicJsonDocument<BodyAllocator> doc(BODY_SIZE);
  const DeserializationError error = deserializeJson(doc, response);
  if (error) {
    Serial.printf("Serveur: reponse illisible (%s)\n", error.c_str());
    return true;
  }
  const uint32_t serverTime = doc["server_time"] | 0UL;
  if (serverTime > 1577836800UL) MeshLink::setServerTime(serverTime);
  if (!(doc["claimed"] | true)) return false;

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
  return true;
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
  bool waiting = false;  // derniere reponse : pas encore ajoutee a un compte
  uint32_t failures = 0;  // echecs consecutifs (journal serie)
  const String url = syncUrl();
  linkState = "connecting";

  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(interval));
    interval = SYNC_MS;
    if (lastSuccess && millis() - lastSuccess > OFFLINE_AFTER_MS) {
      MeshLink::setCloudOnline(false);
      linkState = "connecting";
    }
    if (WiFi.status() != WL_CONNECTED) {
      MeshLink::setCloudOnline(false);
      linkState = "connecting";
      continue;
    }

    const SyncBodyResult sent = buildBody(waiting ? 0 : RECORDS_PER_SYNC);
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
      const bool claimed = applyResponse(response, sent, backlog);
      lastSuccess = millis();
      if (failures) Serial.printf("Serveur: liaison retablie apres %lu echec(s)\n", (unsigned long)failures);
      failures = 0;
      if (!claimed) {
        // Les SLAVES gardent leur journal tant que le MASTER n'a pas de compte.
        if (!waiting) {
          Serial.printf("Serveur: en ligne, en attente d'ajout a un compte (numero %s)\n", Identity::number());
        }
        waiting = true;
        MeshLink::setCloudOnline(false);
        linkState = "waiting";
        interval = WAITING_SYNC_MS;
        continue;
      }
      if (waiting) Serial.println("Serveur: couveuse ajoutee a un compte, envoi du journal");
      waiting = false;
      MeshLink::setCloudOnline(true);
      linkState = "online";
      if (backlog) interval = BACKLOG_SYNC_MS;
      continue;
    }
    failures++;
    if (status > 0) {
      Serial.printf("Serveur: synchronisation refusee (HTTP %d) %s\n", status, http.getString().c_str());
    } else {
      // Detail de l'echec : erreur TLS (certificat, memoire...) et memoire libre.
      char tlsError[96] = "";
      const int tlsCode = usesTls() ? tls.lastError(tlsError, sizeof(tlsError)) : 0;
      Serial.printf("Serveur: injoignable (%s) tls=%d %s | memoire libre %u o, plus grand bloc %u o\n",
                    HTTPClient::errorToString(status).c_str(), tlsCode, tlsError, (unsigned)ESP.getFreeHeap(),
                    (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_8BIT));
    }
    http.end();
    if (status == 409) {
      Serial.println("Serveur: numero de couveuse refuse (deja utilise par une autre carte).");
      MeshLink::setCloudOnline(false);
      linkState = "refused";
      interval = AUTH_ERROR_SYNC_MS;
    } else if (status == 401) {
      Serial.println("Serveur: cle refusee (cle d'une autre carte).");
      MeshLink::setCloudOnline(false);
      linkState = "refused";
      interval = AUTH_ERROR_SYNC_MS;
    }
  }
}

const char* state() { return linkState; }

bool begin() {
  if (!Identity::isMaster()) return false;  // un SLAVE passe par son MASTER
  strlcpy(deviceKey, Identity::cloudKey(), sizeof(deviceKey));
  if (!configured()) {
    Serial.printf("Serveur: synchronisation desactivee (CLOUD_API_URL absent ou cle non enregistree). Couveuse %s\n",
                  Identity::idText());
    return false;
  }
  if (usesTls() && !CLOUD_ROOT_CA[0]) {
    Serial.println("Serveur: CLOUD_ROOT_CA manquant, HTTPS impossible.");
    return false;
  }
  body = static_cast<char*>(malloc(BODY_SIZE));
  if (!body) {
    Serial.println("Serveur: memoire insuffisante pour la synchronisation");
    return false;
  }
  if (xTaskCreatePinnedToCore(syncTask, "gateway-sync", 10240, nullptr, 1, nullptr, 0) != pdPASS) {
    Serial.println("Serveur: impossible de demarrer la tache de synchronisation");
    free(body);
    body = nullptr;
    return false;
  }
  Serial.printf("Serveur: synchronisation active pour la couveuse %s\n", Identity::number());
  return true;
}

}  // namespace GatewayLink

