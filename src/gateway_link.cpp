#include "gateway_link.h"

#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>
#include <freertos/task.h>
#include <ping/ping_sock.h>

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
static constexpr uint32_t OFFLINE_AFTER_MS = 60000;  // comme le serveur (DEVICE_ONLINE_WINDOW_MS)
static constexpr uint32_t RETRY_NOW_MS = 200;        // connexion conservee perdue : nouvel essai immediat
static constexpr size_t RECORDS_PER_SYNC = 30;
static constexpr size_t BODY_SIZE = 28 * 1024;
static constexpr uint32_t HTTP_TIMEOUT_MS = 15000;  // serveur lent apres une periode sans requete
// Sur un lien qui perd des paquets, chaque renvoi TCP attend 3 s, puis 6 s... :
// 10 s ne suffisaient pas toujours a terminer l'echange securise.
static constexpr uint32_t TLS_HANDSHAKE_TIMEOUT_S = 20;
static constexpr uint32_t SLOW_TLS_MS = 4000;       // connexion securisee lente : journalisee
static constexpr uint32_t WIFI_RESTART_AFTER = 6;   // echecs sur connexion neuve avant de relancer le Wi-Fi
static constexpr uint32_t DIAGNOSE_EVERY = 3;       // diagnostic au 1er echec d'une coupure, puis tous les 3
static constexpr uint32_t PROBE_TIMEOUT_MS = 3000;

static char* body = nullptr;
static MasterCore::UploadPlan plan;

static char deviceKey[129] = "";  // copie figee au demarrage (lue par la tache)
static const char NO_INTERNET[] = "no-internet";
static const char* volatile linkState = "off";  // voir gateway_link.h

static bool configured() { return CLOUD_API_URL[0] && deviceKey[0]; }
static bool usesTls() { return strncmp(CLOUD_API_URL, "https://", 8) == 0; }

// Nom du serveur, sans protocole, chemin ni port.
static String serverHost() {
  String host = String(CLOUD_API_URL);
  const int scheme = host.indexOf("://");
  if (scheme >= 0) host.remove(0, scheme + 3);
  const int slash = host.indexOf('/');
  if (slash >= 0) host.remove(slash);
  const int colon = host.indexOf(':');
  if (colon >= 0) host.remove(colon);
  return host;
}

// Port du serveur (443 en HTTPS, sauf s'il est precise dans l'adresse).
static uint16_t serverPort() {
  String host = String(CLOUD_API_URL);
  const int scheme = host.indexOf("://");
  if (scheme >= 0) host.remove(0, scheme + 3);
  const int slash = host.indexOf('/');
  if (slash >= 0) host.remove(slash);
  const int colon = host.indexOf(':');
  if (colon >= 0) return static_cast<uint16_t>(host.substring(colon + 1).toInt());
  return usesTls() ? 443 : 80;
}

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
                       body, BODY_SIZE, WiFi.status() == WL_CONNECTED ? (int)WiFi.RSSI() : 0);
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

// ---------------------------------------------------------------------------
// Diagnostic d'une coupure : ou se perdent les echanges ? La passerelle est
// l'appareil qui partage Internet avec la couveuse (box, PC, telephone).
// ---------------------------------------------------------------------------

// Ping de la passerelle (rappels venant de la tache de ping d'ESP-IDF).
struct PingRun {
  SemaphoreHandle_t done = nullptr;
  volatile uint32_t received = 0;
  volatile uint32_t totalMs = 0;
};
static PingRun pingRun;  // statique : un rappel tardif ne vise jamais une pile liberee

static void onPingSuccess(esp_ping_handle_t session, void*) {
  uint32_t elapsed = 0;
  esp_ping_get_profile(session, ESP_PING_PROF_TIMEGAP, &elapsed, sizeof(elapsed));
  pingRun.totalMs = pingRun.totalMs + elapsed;
}

static void onPingEnd(esp_ping_handle_t session, void*) {
  uint32_t received = 0;
  esp_ping_get_profile(session, ESP_PING_PROF_REPLY, &received, sizeof(received));
  pingRun.received = received;
  xSemaphoreGive(pingRun.done);
}

// Nombre de reponses sur `count` pings (-1 : ping impossible a lancer).
static int pingGateway(uint32_t count, uint32_t& averageMs) {
  averageMs = 0;
  const uint32_t gateway = static_cast<uint32_t>(WiFi.gatewayIP());
  if (!gateway) return -1;
  if (!pingRun.done) pingRun.done = xSemaphoreCreateBinary();
  if (!pingRun.done) return -1;
  xSemaphoreTake(pingRun.done, 0);  // fin d'un ping precedent arrivee en retard
  pingRun.received = 0;
  pingRun.totalMs = 0;

  esp_ping_config_t config = ESP_PING_DEFAULT_CONFIG();
  config.target_addr.type = IPADDR_TYPE_V4;
  config.target_addr.u_addr.ip4.addr = gateway;
  config.count = count;
  config.interval_ms = 300;
  config.timeout_ms = 1000;
  config.task_stack_size = 3072;
  esp_ping_callbacks_t callbacks = {};
  callbacks.on_ping_success = onPingSuccess;
  callbacks.on_ping_end = onPingEnd;
  esp_ping_handle_t session = nullptr;
  if (esp_ping_new_session(&config, &callbacks, &session) != ESP_OK) return -1;
  esp_ping_start(session);
  const bool finished = xSemaphoreTake(pingRun.done, pdMS_TO_TICKS(count * 1500 + 1000)) == pdTRUE;
  esp_ping_stop(session);
  esp_ping_delete_session(session);
  if (!finished) return -1;
  const uint32_t received = pingRun.received;
  if (received) averageMs = pingRun.totalMs / received;
  return static_cast<int>(received);
}

// La passerelle repond-elle au ping quand tout va bien ? Un PC Windows le
// bloque souvent : son silence pendant une coupure ne prouverait alors rien.
enum class GatewayPing : uint8_t { Unknown, Answers, Blocked };
static GatewayPing gatewayPing = GatewayPing::Unknown;
static uint32_t calibratedGateway = 0;

static void calibrateGateway() {
  const uint32_t gateway = static_cast<uint32_t>(WiFi.gatewayIP());
  if (!gateway || (gatewayPing != GatewayPing::Unknown && gateway == calibratedGateway)) return;
  uint32_t averageMs = 0;
  const int replies = pingGateway(2, averageMs);
  if (replies < 0) return;  // nouvel essai apres la prochaine synchronisation
  calibratedGateway = gateway;
  gatewayPing = replies > 0 ? GatewayPing::Answers : GatewayPing::Blocked;
  if (replies > 0) {
    Serial.printf("Serveur: la passerelle %s repond au ping (%lu ms)\n", WiFi.gatewayIP().toString().c_str(),
                  (unsigned long)averageMs);
  } else {
    Serial.printf("Serveur: la passerelle %s ne repond pas au ping (pare-feu) : diagnostic par TCP seulement\n",
                  WiFi.gatewayIP().toString().c_str());
  }
}

// Simple connexion TCP (sans echange securise) : le chemin est-il ouvert ?
static bool tcpProbe(const IPAddress& address, uint16_t port, uint32_t& ms) {
  WiFiClient probe;
  const uint32_t started = millis();
  const bool ok = probe.connect(address, port, static_cast<int32_t>(PROBE_TIMEOUT_MS)) == 1;
  ms = millis() - started;
  probe.stop();
  return ok;
}

enum class Verdict : uint8_t { RadioLost, NoInternet, ServerUnreachable, ExchangesLost };

static void probeText(char* out, size_t size, bool ok, uint32_t ms) {
  snprintf(out, size, "%s (%lu ms)", ok ? "ok" : "ko", (unsigned long)ms);
}

// Ping de la passerelle, puis connexion TCP au serveur et a Internet (1.1.1.1).
static Verdict diagnose(IPAddress server, uint16_t port) {
  char gatewayText[40];
  int replies = -1;
  if (gatewayPing == GatewayPing::Blocked) {
    snprintf(gatewayText, sizeof(gatewayText), "ping bloque");
  } else {
    uint32_t averageMs = 0;
    replies = pingGateway(3, averageMs);
    if (replies < 0) {
      snprintf(gatewayText, sizeof(gatewayText), "ping impossible");
    } else {
      snprintf(gatewayText, sizeof(gatewayText), "ping %d/3 (%lu ms)", replies, (unsigned long)averageMs);
    }
  }
  if (!static_cast<uint32_t>(server)) WiFi.hostByName(serverHost().c_str(), server);
  uint32_t serverMs = 0;
  uint32_t internetMs = 0;
  const bool serverOk = static_cast<uint32_t>(server) && tcpProbe(server, port, serverMs);
  const bool internetOk = tcpProbe(IPAddress(1, 1, 1, 1), 443, internetMs);
  char serverText[24];
  char internetText[24];
  probeText(serverText, sizeof(serverText), serverOk, serverMs);
  probeText(internetText, sizeof(internetText), internetOk, internetMs);

  Verdict verdict;
  const char* conclusion;
  if (gatewayPing == GatewayPing::Answers && replies == 0) {
    verdict = Verdict::RadioLost;
    conclusion = "la passerelle ne repond plus : liaison radio perdue";
  } else if (!serverOk && !internetOk) {
    verdict = Verdict::NoInternet;
    conclusion = "Wi-Fi connecte mais sans acces a Internet";
  } else if (!serverOk) {
    verdict = Verdict::ServerUnreachable;
    conclusion = "Internet OK mais serveur injoignable";
  } else {
    verdict = Verdict::ExchangesLost;
    conclusion = "connexion etablie mais echanges perdus";
  }
  Serial.printf("Diagnostic: passerelle %s %s | serveur %s TCP %s | Internet 1.1.1.1 TCP %s => %s\n",
                WiFi.gatewayIP().toString().c_str(), gatewayText, server.toString().c_str(), serverText,
                internetText, conclusion);
  return verdict;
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
  bool waiting = false;        // derniere reponse : pas encore ajoutee a un compte
  uint32_t failures = 0;       // echecs consecutifs (journal serie)
  uint32_t freshFailures = 0;  // dont echecs sur une connexion neuve : diagnostic, relance du Wi-Fi
  uint32_t failedSince = 0;    // debut de la coupure en cours
  IPAddress serverIp;          // adresse de la derniere connexion securisee
  const String url = syncUrl();
  const String host = serverHost();
  const uint16_t port = serverPort();
  linkState = "connecting";

  auto noteFailure = [&]() {
    failures++;
    if (!failedSince) failedSince = millis() | 1;
  };

  // Echec sur une connexion neuve : journal, puis diagnostic et reaction.
  auto onFailure = [&](const char* phase, const char* detail, uint32_t took) {
    noteFailure();
    freshFailures++;
    Serial.printf("Serveur: injoignable (%s : %s, %lu ms) | Wi-Fi %d dBm canal %d | memoire libre %u o, plus grand "
                  "bloc %u o\n",
                  phase, detail, (unsigned long)took, (int)WiFi.RSSI(), (int)WiFi.channel(),
                  (unsigned)ESP.getFreeHeap(), (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_8BIT));
    if (freshFailures == 1 || freshFailures % DIAGNOSE_EVERY == 0) {
      const Verdict verdict = diagnose(serverIp, port);
      if (verdict == Verdict::NoInternet) {
        linkState = NO_INTERNET;
      } else if (linkState == NO_INTERNET) {
        linkState = "connecting";
      }
      if (verdict == Verdict::RadioLost) {
        Serial.println("Serveur: reconnexion du Wi-Fi");
        WiFi.reconnect();
        return;
      }
    }
    // Dernier recours, inutile si le partage de connexion n'a plus Internet.
    if (freshFailures % WIFI_RESTART_AFTER == 0 && linkState != NO_INTERNET) {
      Serial.printf("Serveur: injoignable depuis %lu essais, reconnexion du Wi-Fi\n", (unsigned long)freshFailures);
      WiFi.reconnect();
    }
  };

  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(interval));
    interval = SYNC_MS;
    if (lastSuccess && millis() - lastSuccess > OFFLINE_AFTER_MS) {
      MeshLink::setCloudOnline(false);
      if (linkState != NO_INTERNET) linkState = "connecting";
    }
    if (WiFi.status() != WL_CONNECTED) {
      MeshLink::setCloudOnline(false);
      linkState = "connecting";
      continue;
    }

    // Connexion securisee ouverte ici plutot que par HTTPClient : sa duree et
    // l'adresse du serveur sont connues. HTTPClient la reutilise ensuite.
    const bool reused = usesTls() && tls.connected();
    if (usesTls() && !reused) {
      IPAddress resolved;
      const uint32_t resolveStarted = millis();
      if (WiFi.hostByName(host.c_str(), resolved) != 1) {
        onFailure("adresse du serveur", "DNS en echec", millis() - resolveStarted);
        continue;
      }
      const uint32_t started = millis();
      const bool opened = tls.connect(host.c_str(), port, static_cast<int32_t>(HTTP_TIMEOUT_MS)) == 1;
      const uint32_t took = millis() - started;
      if (!opened) {
        char tlsError[96] = "";
        const int tlsCode = tls.lastError(tlsError, sizeof(tlsError));
        tls.stop();
        char detail[128];
        snprintf(detail, sizeof(detail), "tls=%d %s", tlsCode, tlsError);
        serverIp = resolved;
        onFailure("connexion securisee", detail, took);
        continue;
      }
      tls.setTimeout(HTTP_TIMEOUT_MS);  // comme HTTPClient::connect()
      const IPAddress address = tls.remoteIP();
      if (failures || took > SLOW_TLS_MS || !(address == serverIp)) {
        Serial.printf("Serveur: connexion securisee a %s en %lu ms\n", address.toString().c_str(),
                      (unsigned long)took);
      }
      serverIp = address;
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
    const uint32_t postedAt = millis();
    const int status = http.POST(reinterpret_cast<uint8_t*>(body), strlen(body));
    if (status == 200) {
      const String response = http.getString();
      http.end();
      bool backlog = false;
      const bool claimed = applyResponse(response, sent, backlog);
      lastSuccess = millis();
      if (failures) {
        Serial.printf("Serveur: liaison retablie apres %lu echec(s) en %lu s | Wi-Fi %d dBm\n",
                      (unsigned long)failures, (unsigned long)((lastSuccess - failedSince) / 1000),
                      (int)WiFi.RSSI());
      }
      failures = 0;
      freshFailures = 0;
      failedSince = 0;
      calibrateGateway();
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
    if (status > 0) {
      noteFailure();
      Serial.printf("Serveur: synchronisation refusee (HTTP %d) %s\n", status, http.getString().c_str());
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
      continue;
    }

    // Erreur reseau pendant la requete (HTTPClient a deja ferme la connexion).
    const uint32_t took = millis() - postedAt;
    http.end();
    tls.stop();
    const String error = HTTPClient::errorToString(status);
    if (reused) {
      // Connexion conservee coupee sans prevenir (partage de connexion,
      // serveur) : nouvel essai tout de suite sur une connexion neuve.
      noteFailure();
      Serial.printf("Serveur: connexion conservee perdue (%s apres %lu ms), nouvel essai immediat\n", error.c_str(),
                    (unsigned long)took);
      interval = RETRY_NOW_MS;
      continue;
    }
    onFailure("reponse", error.c_str(), took);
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
