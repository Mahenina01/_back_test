// Serveur web local du module (MASTER ou SLAVE) : portail de secours et API locale.
//
// - Portail de secours (src/rescue_page.cpp) servi sur "/" : etat, commandes,
//   Wi-Fi, reseau MASTER/SLAVE, mise a jour OTA, diagnostic, redemarrage.
//   Il ne depend ni de l'application, ni du serveur, ni d'Internet.
// - API locale utilisee par la plateforme OFFLINE (APK / Desktop) :
//   /api/state, /api/info, /api/journal, /api/command + WebSocket (port 81).
// Le serveur ecoute sur toutes les interfaces : point d'acces du module
// (http://192.168.4.1) et, pour le MASTER, le reseau Wi-Fi local.
// La synchronisation avec le serveur Cloud est dans gateway_link.cpp (MASTER).
#include <ArduinoOTA.h>
#include <LittleFS.h>
#include <Preferences.h>
#include <Update.h>
#include <WebServer.h>
#include <WebSocketsServer.h>
#include <WiFi.h>
#include <esp_system.h>

#include "config.h"
#include "core.h"
#include "gateway_link.h"
#include "identity.h"
#include "mesh_link.h"
#include "net.h"
#include "rescue_page.h"
#include "settings.h"
#include "wifi_config.h"

#if __has_include("secrets.h")
#include "secrets.h"  // OTA_PASSWORD, LOCAL_AP_PASSWORD, MAINTENANCE_PASSWORD
#endif
#ifndef OTA_PASSWORD
#define OTA_PASSWORD ""
#endif
// Mot de passe WPA2 du point d'acces local (8 caracteres minimum).
#ifndef LOCAL_AP_PASSWORD
#define LOCAL_AP_PASSWORD AP_PASS
#endif
// Mot de passe des actions de maintenance du portail (Wi-Fi, reseau, OTA,
// redemarrage), utilisateur "admin". Non defini dans secrets.h : admin123, ce
// qui active la mise a jour par le portail. Defini vide : OTA_PASSWORD, puis le
// mot de passe du point d'acces (mise a jour par le portail alors refusee).
#ifndef MAINTENANCE_PASSWORD
#define MAINTENANCE_PASSWORD "admin123"
#endif

namespace Net {

bool apOn = false;

static WebServer server(80);
static WebSocketsServer ws(81);
static bool serverStarted = false;
static bool arduinoOtaStarted = false;
static bool rescueAp = false;        // point d'acces ouvert automatiquement (non memorise)
// Fermeture demandee (ecran, portail, application) : le point d'acces de secours
// ne le rouvre plus avant une reouverture manuelle ou le prochain demarrage.
static bool apHeldClosed = false;
static uint32_t apRestartAt = 0;     // nouveau nom / mot de passe : relance differee
// Nom et mot de passe du point d'acces choisis dans l'application (NVS "apcfg").
// Vides : nom Couveuse-XXXX et mot de passe du firmware.
static char apCustomSsid[33] = "";
static char apCustomPass[64] = "";
static constexpr const char* AP_NS = "apcfg";
static uint32_t wifiDownSince = 0;   // MASTER : debut de la perte du Wi-Fi
static uint32_t wifiUpSince = 0;
static uint32_t lastPush = 0;
static uint32_t restartAt = 0;       // redemarrage differe (laisse partir la reponse)
static bool factoryResetPending = false;  // effacement avant ce redemarrage
// Passage en ligne demande depuis l'application (POST /api/online), quel que
// soit le role : le Wi-Fi de la ferme est d'abord essaye, point d'acces ouvert.
// Une couveuse non MASTER ne le devient (redemarrage) qu'une fois le Wi-Fi
// joint : un mauvais mot de passe ne change rien a son role.
static uint32_t onlineSince = 0;       // essai en cours depuis (0 : aucun)
static uint32_t onlineJoinedAt = 0;    // Wi-Fi joint : role applique peu apres
static bool onlineBecomeMaster = false;
static const char* onlineState = "idle";  // idle | trying | ok | failed
static constexpr uint32_t ONLINE_TRY_MS = 45000;
static constexpr uint32_t ONLINE_APPLY_MS = 5000;  // laisse l'application lire l'adresse obtenue
static char buffer[8192];

static constexpr uint32_t RESCUE_AP_AFTER_MS = 120000;  // 2 min sans Wi-Fi -> point d'acces de secours
static constexpr uint32_t RESCUE_AP_CLOSE_MS = 300000;  // ferme 5 min apres le retour du Wi-Fi (sans client)

// Origines autorisees a lire l'API locale depuis un autre domaine (CORS) :
// application Desktop (app://), APK (http://localhost) et developpement.
static const char* const ALLOWED_ORIGINS[] = {
    "app://couveuse", "http://localhost", "https://localhost", "capacitor://localhost",
    "http://localhost:5175",  // npm run dev:app
};

static const char* maintenancePassword() {
  if (MAINTENANCE_PASSWORD[0]) return MAINTENANCE_PASSWORD;
  if (OTA_PASSWORD[0]) return OTA_PASSWORD;
  return strlen(LOCAL_AP_PASSWORD) >= 8 ? LOCAL_AP_PASSWORD : AP_PASS;
}

// Mot de passe par defaut (public) : la mise a jour par le portail est refusee.
static bool defaultPassword() {
  const char* pw = maintenancePassword();
  return strlen(pw) < 8 || !strcmp(pw, AP_PASS) || !strcmp(pw, "changez-moi-123");
}

static bool originAllowed(const String& origin) {
  for (const char* allowed : ALLOWED_ORIGINS)
    if (origin == allowed) return true;
  return false;
}

static bool sameOrigin(const String& origin) {
  return origin == String("http://") + server.hostHeader();
}

static void cors() {
  const String origin = server.header("Origin");
  if (origin.length() && originAllowed(origin)) {
    server.sendHeader("Access-Control-Allow-Origin", origin);
    server.sendHeader("Vary", "Origin");
  }
}

static void sendJson(int code, const char* json) {
  server.sendHeader("Cache-Control", "no-store");
  server.send(code, "application/json", json);
}

// Actions de maintenance (portail et plateforme OFFLINE APK / Desktop) :
// mot de passe de maintenance en en-tete Authorization explicite (pas de
// dialogue navigateur, donc pas d'identifiants rejoues par une autre page) ;
// origine : le portail lui-meme ou l'application.
// Requete arrivee par le point d'acces de CETTE couveuse (pas par le Wi-Fi de la
// ferme) : l'appareil est sur place, connecte a son reseau. Comme un module du
// projet de reference, aucun mot de passe de maintenance n'est alors demande :
// l'assistant MASTER/SLAVE se deroule sans saisie. Le point d'acces d'un SLAVE ne
// s'ouvre que depuis son ecran (presence physique) ; celui du MASTER est protege
// par son propre mot de passe Wi-Fi.
static bool viaOwnAp() {
  if (!apOn) return false;
  return server.client().localIP() == WiFi.softAPIP();
}

// Couveuse neuve (role pas encore choisi) ou connexion par son point d'acces :
// configurable sans mot de passe de maintenance (assistant d'installation).
// Par le Wi-Fi de la ferme, le mot de passe reste exige.
static bool authorizedApp() {
  cors();
  const String origin = server.header("Origin");
  if (origin.length() && !sameOrigin(origin) && !originAllowed(origin)) {
    sendJson(403, "{\"error\":\"origine refusee\"}");
    return false;
  }
  if (!Identity::configured() || viaOwnAp()) return true;
  if (!server.authenticate("admin", maintenancePassword())) {
    sendJson(401, "{\"error\":\"mot de passe de maintenance requis\"}");
    return false;
  }
  return true;
}

static void sendError(int code, const char* message) {
  char json[192];
  snprintf(json, sizeof(json), "{\"error\":\"%s\"}", message);
  sendJson(code, json);
}

static void outputsOff() {
  digitalWrite(PIN_HEATER, OUT_OFF);
  digitalWrite(PIN_HUMIDIFIER, OUT_OFF);
  digitalWrite(PIN_MOTOR_IN1, OUT_OFF);
  digitalWrite(PIN_MOTOR_IN2, OUT_OFF);
}

static const char* statusName(core::CmdResult r) {
  switch (r) {
    case core::CmdResult::Received: return "received";
    case core::CmdResult::Executing: return "executing";
    case core::CmdResult::Succeeded: return "acknowledged";
    case core::CmdResult::Failed: return "failed";
    default: return "pending";
  }
}

static const char* resetReason() {
  switch (esp_reset_reason()) {
    case ESP_RST_POWERON: return "mise sous tension";
    case ESP_RST_SW: return "redemarrage logiciel";
    case ESP_RST_PANIC: return "erreur logicielle (panic)";
    case ESP_RST_INT_WDT:
    case ESP_RST_TASK_WDT:
    case ESP_RST_WDT: return "chien de garde";
    case ESP_RST_BROWNOUT: return "baisse de tension";
    case ESP_RST_DEEPSLEEP: return "reveil";
    case ESP_RST_EXT: return "broche reset";
    default: return "inconnue";
  }
}

static void apSsid(char* out, size_t size, bool custom = true) {
  if (custom && apCustomSsid[0]) {
    strlcpy(out, apCustomSsid, size);
    return;
  }
  const core::MacAddr& mac = MeshLink::self();
  snprintf(out, size, "%s-%02X%02X", AP_SSID, mac.b[4], mac.b[5]);  // unique par module
}

static const char* apPassword() {
  if (apCustomPass[0]) return apCustomPass;
  return strlen(LOCAL_AP_PASSWORD) >= 8 ? LOCAL_AP_PASSWORD : AP_PASS;
}

static void loadApConfig() {
  Preferences p;
  if (!p.begin(AP_NS, true)) return;  // namespace absent : valeurs par defaut
  p.getString("ssid", apCustomSsid, sizeof(apCustomSsid));
  p.getString("pass", apCustomPass, sizeof(apCustomPass));
  p.end();
}

// Nom : 1 a 32 caracteres imprimables. Mot de passe WPA2 : 8 a 63 caracteres.
static const char* validApText(const String& value, size_t minLen, size_t maxLen) {
  if (value.length() < minLen || value.length() > maxLen) return "longueur";
  for (size_t i = 0; i < value.length(); i++)
    if ((uint8_t)value[i] < 32 || (uint8_t)value[i] > 126) return "caractere";
  return nullptr;
}

static void json(char* out, size_t size, const char* text) {  // echappe " et \ pour /api/info
  size_t n = 0;
  for (const char* c = text; *c && n + 2 < size; c++) {
    if (*c == '"' || *c == '\\') out[n++] = '\\';
    out[n++] = *c;
  }
  out[n] = 0;
}

// ------------------------------------------------------------ API locale
static void handleState() {
  cors();
  if (!MeshLink::statusJson(buffer, sizeof(buffer))) {
    sendJson(500, "{\"error\":\"etat trop volumineux\"}");
    return;
  }
  sendJson(200, buffer);
}

static void handleInfo() {
  cors();
  char rawSsid[33], ssid[67];
  apSsid(rawSsid, sizeof(rawSsid));
  json(ssid, sizeof(ssid), rawSsid);
  MeshLink::MeshConfigInfo mesh;
  MeshLink::meshConfig(mesh);
  const bool master = Identity::isMaster();
  // a configurer, ou essai de passage en ligne : Wi-Fi visible quel que soit le role
  const bool wifiCapable = master || !Identity::configured() || strcmp(onlineState, "idle") != 0;
  const bool staUp = WiFi.status() == WL_CONNECTED;
  String staSsid = wifiCapable ? String(WifiConfig::ssid()) : String("");
  staSsid.replace("\\", "\\\\");
  staSsid.replace("\"", "\\\"");
  snprintf(buffer, sizeof(buffer),
           "{\"role\":\"%s\",\"number\":\"%s\",\"id\":\"%s\",\"name\":\"%s\",\"id_source\":\"%s\",\"restart_pending\":%s,"
           "\"fw\":\"%s\",\"ws_port\":81,\"sdk\":\"%s\",\"chip\":\"%s rev %u\",\"uptime_s\":%lu,"
           "\"reset_reason\":\"%s\",\"heap_free\":%lu,\"heap_min\":%lu,\"sketch_size\":%lu,\"sketch_free\":%lu,"
           "\"wifi\":{\"configured\":%s,\"ssid\":\"%s\",\"connected\":%s,\"ip\":\"%s\",\"rssi\":%d,\"try\":\"%s\"},"
           "\"ap\":{\"on\":%s,\"rescue\":%s,\"always\":%s,\"held_closed\":%s,\"custom\":%s,"
           "\"ssid\":\"%s\",\"ip\":\"%s\",\"clients\":%d},"
           "\"mesh\":{\"radio\":%s,\"channel\":%u,\"key\":\"%s\",\"fingerprint\":\"%s\"},"
           "\"cloud\":{\"state\":\"%s\",\"online\":%s},"
           "\"maintenance\":{\"default_password\":%s,\"http_ota\":%s,\"arduino_ota\":%s,\"direct\":%s}}",
           Identity::roleName(), Identity::number(), Identity::idText(), Identity::name(), Identity::idSource(),
           Identity::pendingRestart() ? "true" : "false", FW_VERSION, ESP.getSdkVersion(), ESP.getChipModel(),
           (unsigned)ESP.getChipRevision(), (unsigned long)(millis() / 1000), resetReason(),
           (unsigned long)ESP.getFreeHeap(), (unsigned long)ESP.getMinFreeHeap(), (unsigned long)ESP.getSketchSize(),
           (unsigned long)ESP.getFreeSketchSpace(), (wifiCapable && WifiConfig::configured()) ? "true" : "false",
           staSsid.c_str(), staUp ? "true" : "false", staUp ? WiFi.localIP().toString().c_str() : "",
           staUp ? WiFi.RSSI() : 0, onlineState, apOn ? "true" : "false", rescueAp ? "true" : "false",
           S.apEnabled ? "true" : "false", apHeldClosed ? "true" : "false",
           (apCustomSsid[0] || apCustomPass[0]) ? "true" : "false", ssid,
           apOn ? WiFi.softAPIP().toString().c_str() : "", apOn ? WiFi.softAPgetStationNum() : 0,
           MeshLink::radioEnabled() ? "true" : "false", MeshLink::channel(), mesh.keySource, mesh.fingerprint,
           master ? GatewayLink::state() : "off", (master && MeshLink::cloudOnline()) ? "true" : "false",
           defaultPassword() ? "true" : "false", defaultPassword() ? "false" : "true",
           (arduinoOtaStarted && OTA_PASSWORD[0]) ? "true" : "false",
           (!Identity::configured() || viaOwnAp()) ? "true" : "false");
  sendJson(200, buffer);
}

// ------------------------------------------------ Organisation MASTER/SLAVE
static void handleModules() {
  cors();
  if (!MeshLink::modulesJson(buffer, sizeof(buffer))) {
    sendJson(500, "{\"error\":\"liste trop volumineuse\"}");
    return;
  }
  sendJson(200, buffer);
}

static void handleModulesPost() {
  if (!authorizedApp()) return;
  uint32_t request = 0;
  const char* error = nullptr;
  if (!MeshLink::organise(server.arg("id").c_str(), server.arg("op").c_str(), request, error)) {
    sendError(409, error ? error : "refusee");
    return;
  }
  char json[64];
  if (request) snprintf(json, sizeof(json), "{\"request\":%lu}", (unsigned long)request);
  else snprintf(json, sizeof(json), "{\"done\":true}");
  sendJson(request ? 202 : 200, json);
}

static void handleModulesOp() {
  cors();
  const uint32_t request = strtoul(server.arg("request").c_str(), nullptr, 10);
  if (!request || !MeshLink::organiseStatusJson(request, buffer, sizeof(buffer))) {
    sendJson(404, "{\"error\":\"operation inconnue\"}");
    return;
  }
  sendJson(200, buffer);
}

static void handleIdentity() {
  if (!authorizedApp()) return;
  if (server.hasArg("name")) {
    if (const char* error = Identity::setName(server.arg("name").c_str())) {
      sendError(400, error);
      return;
    }
    MeshLink::refreshIdentity();
  }
  if (server.hasArg("id") && server.arg("id") != Identity::idText()) {
    if (const char* error = Identity::setId(server.arg("id").c_str())) {
      sendError(400, error);
      return;
    }
  } else if (server.arg("regenerate") == "1") {
    if (const char* error = Identity::regenerateId()) {
      sendError(500, error);
      return;
    }
  }
  snprintf(buffer, sizeof(buffer), "{\"ok\":true,\"restart_required\":%s}",
           Identity::pendingRestart() ? "true" : "false");
  sendJson(200, buffer);
}

// role=master|slave ; master=<CLOUD_INCUBATOR_ID> (SLAVE, assistant
// d'installation) : MASTER qui associera cette couveuse.
static void handleRole() {
  if (!authorizedApp()) return;
  const String role = server.arg("role");
  if (role != "master" && role != "slave") {
    sendError(400, "role attendu : master ou slave");
    return;
  }
  String wanted = server.arg("master");
  wanted.trim();
  wanted.toLowerCase();
  if (role == "master") MeshLink::ensureKey();  // pourra avoir des SLAVES
  if (const char* error = MeshLink::setOwnRole(role == "master", wanted.c_str())) {
    sendError(strstr(error, "NVS") ? 500 : 400, error);
    return;
  }
  sendJson(200, Identity::pendingRestart() ? "{\"ok\":true,\"restarting\":true}" : "{\"ok\":true,\"restarting\":false}");
}

static void handleJournal() {
  cors();
  const uint32_t after = strtoul(server.arg("after").c_str(), nullptr, 10);
  long limit = server.arg("limit").toInt();
  if (limit <= 0 || limit > 60) limit = 60;
  if (!MeshLink::journalJson(after, (size_t)limit, buffer, sizeof(buffer))) {
    sendJson(500, "{\"error\":\"journal illisible\"}");
    return;
  }
  sendJson(200, buffer);
}

static void handleCommandPost() {
  cors();
  // Une page Internet quelconque ne doit pas pouvoir piloter la couveuse.
  const String origin = server.header("Origin");
  if (origin.length() && !sameOrigin(origin) && !originAllowed(origin)) {
    sendJson(403, "{\"error\":\"origine refusee\"}");
    return;
  }
  const String target = server.arg("target");
  const String actuator = server.arg("actuator");
  const String action = server.arg("action");
  char id[37];
  const char* error = nullptr;
  if (!MeshLink::localCommand(target.c_str(), actuator.c_str(), action.c_str(), id, error)) {
    char json[96];
    snprintf(json, sizeof(json), "{\"error\":\"%s\"}", error ? error : "refusee");
    sendJson(400, json);
    return;
  }
  char json[64];
  snprintf(json, sizeof(json), "{\"id\":\"%s\"}", id);
  sendJson(202, json);
}

static void handleCommandGet() {
  cors();
  core::CmdResult status;
  uint8_t detail = 0;
  if (!MeshLink::localCommandStatus(server.arg("id").c_str(), status, detail)) {
    sendJson(404, "{\"error\":\"commande inconnue\"}");
    return;
  }
  char json[128];
  snprintf(json, sizeof(json), "{\"status\":\"%s\",\"detail\":\"%s\"}", statusName(status), core::cmdDetailText(detail));
  sendJson(200, json);
}

// Pre-requete CORS (Chrome : acces au reseau prive depuis l'application).
static void handleNotFound() {
  if (server.method() == HTTP_OPTIONS) {
    const String origin = server.header("Origin");
    if (origin.length() && originAllowed(origin)) {
      server.sendHeader("Access-Control-Allow-Origin", origin);
      server.sendHeader("Access-Control-Allow-Methods", "GET, POST");
      server.sendHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      server.sendHeader("Access-Control-Allow-Private-Network", "true");
      server.sendHeader("Access-Control-Max-Age", "600");
      server.sendHeader("Vary", "Origin");
    }
    server.send(204);
    return;
  }
  sendJson(404, "{\"error\":\"introuvable\"}");
}

// ------------------------------------------------------------ Maintenance
// Un SLAVE n'utilise jamais le Wi-Fi ; une couveuse a configurer peut le preparer.
static bool slaveRole() { return Identity::configured() && !Identity::isMaster(); }

// Recherche des reseaux : toutes les couveuses (un SLAVE peut passer en ligne).
static void handleWifiScan() {
  cors();
  const int16_t found = WiFi.scanComplete();
  if (found == WIFI_SCAN_FAILED) {
    WiFi.scanNetworks(true, false);
    sendJson(202, "{\"scanning\":true}");
    return;
  }
  if (found == WIFI_SCAN_RUNNING) {
    sendJson(202, "{\"scanning\":true}");
    return;
  }
  size_t n = snprintf(buffer, sizeof(buffer), "{\"scanning\":false,\"networks\":[");
  for (int16_t i = 0; i < found && n < sizeof(buffer) - 128; i++) {
    String name = WiFi.SSID(i);
    name.replace("\\", "\\\\");
    name.replace("\"", "\\\"");
    n += snprintf(buffer + n, sizeof(buffer) - n, "%s{\"ssid\":\"%s\",\"rssi\":%d,\"channel\":%ld,\"open\":%s}",
                  i ? "," : "", name.c_str(), WiFi.RSSI(i), (long)WiFi.channel(i),
                  WiFi.encryptionType(i) == WIFI_AUTH_OPEN ? "true" : "false");
  }
  snprintf(buffer + n, sizeof(buffer) - n, "]}");
  WiFi.scanDelete();
  sendJson(200, buffer);
}

static void handleWifiSave() {
  if (!authorizedApp()) return;
  if (slaveRole()) {
    sendJson(409, "{\"error\":\"un SLAVE n'utilise pas le Wi-Fi\"}");
    return;
  }
  if (!WifiConfig::save(server.arg("ssid").c_str(), server.arg("password").c_str())) {
    sendJson(400, "{\"error\":\"nom de reseau ou mot de passe invalide (8 caracteres minimum)\"}");
    return;
  }
  sendJson(200, "{\"ok\":true}");
  if (Identity::isMaster()) WifiConfig::connect();  // le point d'acces reste actif pendant la tentative
}

// Passage en ligne, quel que soit le role : ssid, password (vide : reseau
// ouvert). Suivi : /api/info wifi.try = trying | ok | failed, puis cloud.state.
// Aucune cle a saisir : la couveuse se presente seule au serveur avec son
// numero ; son proprietaire l'ajoute ensuite a son compte avec ce numero.
static void handleOnline() {
  if (!authorizedApp()) return;
  String ssid = server.arg("ssid");
  ssid.trim();
  if (!WifiConfig::save(ssid.c_str(), server.arg("password").c_str())) {
    sendError(400, "nom du Wi-Fi ou mot de passe invalide (8 caracteres minimum)");
    return;
  }
  onlineBecomeMaster = !Identity::isMaster();
  onlineJoinedAt = 0;
  onlineSince = millis() ? millis() : 1;
  onlineState = "trying";
  sendJson(200, onlineBecomeMaster ? "{\"ok\":true,\"becomes_master\":true}" : "{\"ok\":true,\"becomes_master\":false}");
  WifiConfig::connect(true);  // le point d'acces reste ouvert pendant l'essai
}

static void handleMeshSave() {
  if (!authorizedApp()) return;
  String key = server.arg("key");
  key.trim();
  key.toUpperCase();
  if (const char* error = MeshLink::saveMeshKey(key.c_str())) {
    sendError(400, error);
    return;
  }
  sendJson(200, "{\"ok\":true,\"restart_required\":true}");
}

// Cle de l'installation (assistant : transmise du MASTER aux nouvelles couveuses
// sans que l'utilisateur la voie). Lue par le point d'acces de la couveuse, ou
// avec le mot de passe de maintenance par le Wi-Fi de la ferme.
static void handleMeshGet() {
  if (!authorizedApp()) return;
  char key[65];
  if (!MeshLink::meshKeyHex(key, sizeof(key))) {
    sendError(404, "aucune cle d'installation");
    return;
  }
  char json[96];
  snprintf(json, sizeof(json), "{\"key\":\"%s\"}", key);
  sendJson(200, json);
}

// Point d'acces : ouverture/fermeture (on=1/0), nom (ssid), mot de passe
// (password) ou retour aux valeurs du firmware (reset=1). Portail et application.
const char* saveApCredentials(const char* ssid, const char* password) {
  String name = ssid ? ssid : "";
  name.trim();
  if (validApText(name, 1, 32)) return "Nom : 1 a 32 caracteres (sans accent).";
  if (validApText(String(password ? password : ""), 8, 63)) return "Mot de passe : 8 a 63 caracteres.";
  strlcpy(apCustomSsid, name.c_str(), sizeof(apCustomSsid));
  strlcpy(apCustomPass, password, sizeof(apCustomPass));
  Preferences p;
  if (!p.begin(AP_NS, false)) return "Enregistrement impossible.";
  p.putString("ssid", apCustomSsid);
  p.putString("pass", apCustomPass);
  p.end();
  if (apOn) apRestartAt = millis() + 800;  // les clients se reconnectent au nouveau nom
  return nullptr;
}

static void handleApSave() {
  if (!authorizedApp()) return;
  const bool reset = server.arg("reset") == "1";
  const bool later = server.arg("later") == "1";  // nouveau nom au prochain demarrage
  const bool hasSsid = server.hasArg("ssid") && server.arg("ssid").length();
  const bool hasPass = server.hasArg("password") && server.arg("password").length();
  String ssid = server.arg("ssid");
  ssid.trim();
  if (hasSsid && validApText(ssid, 1, 32)) {
    sendJson(400, "{\"error\":\"nom du point d'acces : 1 a 32 caracteres (lettres, chiffres, ponctuation)\"}");
    return;
  }
  if (hasPass && validApText(server.arg("password"), 8, 63)) {
    sendJson(400, "{\"error\":\"mot de passe du point d'acces : 8 a 63 caracteres\"}");
    return;
  }
  const bool changed = reset || hasSsid || hasPass;
  if (changed) {
    if (reset) {
      apCustomSsid[0] = 0;
      apCustomPass[0] = 0;
    }
    if (hasSsid) strlcpy(apCustomSsid, ssid.c_str(), sizeof(apCustomSsid));
    if (hasPass) strlcpy(apCustomPass, server.arg("password").c_str(), sizeof(apCustomPass));
    Preferences p;
    if (p.begin(AP_NS, false)) {
      p.putString("ssid", apCustomSsid);
      p.putString("pass", apCustomPass);
      p.end();
    }
  }
  sendJson(200, changed ? "{\"ok\":true,\"reconnect\":true}" : "{\"ok\":true}");
  // La reponse part avant toute coupure du point d'acces (client peut-etre dessus).
  if (server.hasArg("on")) {
    const bool on = server.arg("on") == "1";
    if (!on) {
      setAp(false);
      return;
    }
    if (!apOn) {
      setAp(true);
      return;
    }
    S.apEnabled = true;
    settingsSave();
    apHeldClosed = false;
  }
  if (changed && apOn && !later) apRestartAt = millis() + 800;
}

// Redemarrage : portail ou plateforme OFFLINE (applique un identifiant, une cle
// ou un role modifies localement).
static void handleReboot() {
  if (!authorizedApp()) return;
  sendJson(200, "{\"ok\":true}");
  restartAt = millis() + 800;
}

// Remise a l'etat d'usine : meme autorisation que les autres reglages (point
// d'acces de la couveuse, ou mot de passe par le Wi-Fi de la ferme). confirm=1
// evite un effacement par erreur.
static void handleFactoryReset() {
  if (!authorizedApp()) return;
  if (server.arg("confirm") != "1") {
    sendError(400, "confirmation attendue (confirm=1)");
    return;
  }
  sendJson(200, "{\"ok\":true,\"restarting\":true}");
  scheduleFactoryReset(800);
}

// Mise a jour par televersement (portail) : refusee avec le mot de passe par defaut.
static bool otaAllowed = false;
static bool otaFailed = false;

static void handleOtaUpload() {
  HTTPUpload& upload = server.upload();
  if (upload.status == UPLOAD_FILE_START) {
    otaFailed = false;
    const String origin = server.header("Origin");
    otaAllowed = !defaultPassword() && (!origin.length() || sameOrigin(origin)) &&
                 server.authenticate("admin", maintenancePassword());
    if (!otaAllowed) return;
    // Le televersement bloque la boucle : sorties de puissance coupees avant.
    outputsOff();
    Core::wdtPause();
    if (!Update.begin(UPDATE_SIZE_UNKNOWN, U_FLASH)) otaFailed = true;
    Serial.printf("OTA portail: %s\n", upload.filename.c_str());
  } else if (!otaAllowed || otaFailed) {
    if (upload.status == UPLOAD_FILE_END || upload.status == UPLOAD_FILE_ABORTED) {
      if (otaAllowed) {
        Update.abort();
        Core::wdtResume();
      }
    }
  } else if (upload.status == UPLOAD_FILE_WRITE) {
    if (Update.write(upload.buf, upload.currentSize) != upload.currentSize) otaFailed = true;
  } else if (upload.status == UPLOAD_FILE_END) {
    if (!Update.end(true)) otaFailed = true;  // verifie l'image (en-tete, taille)
    Core::wdtResume();
  } else if (upload.status == UPLOAD_FILE_ABORTED) {
    Update.abort();
    otaFailed = true;
    Core::wdtResume();
  }
}

static void handleOtaDone() {
  if (!otaAllowed) {
    if (defaultPassword()) sendJson(403, "{\"error\":\"definissez MAINTENANCE_PASSWORD pour activer la mise a jour\"}");
    else sendJson(401, "{\"error\":\"mot de passe de maintenance requis\"}");
    return;
  }
  if (otaFailed || Update.hasError()) {
    char json[160];
    snprintf(json, sizeof(json), "{\"error\":\"mise a jour refusee : %s\"}", Update.errorString());
    sendJson(400, json);
    return;
  }
  sendJson(200, "{\"ok\":true,\"restarting\":true}");
  restartAt = millis() + 1000;
}

// ------------------------------------------------------------ Demarrage
static void startArduinoOta() {
  if (arduinoOtaStarted || !OTA_PASSWORD[0]) return;
  char ssid[33];
  apSsid(ssid, sizeof(ssid), false);  // nom d'hote : jamais le nom libre (espaces...)
  ArduinoOTA.setHostname(ssid);
  ArduinoOTA.setPassword(OTA_PASSWORD);
  // Le televersement bloque loop() (~30 s) : chauffage, humidificateur et
  // moteur hors tension avant, sinon ils resteraient dans leur etat courant.
  ArduinoOTA.onStart([]() {
    outputsOff();
    Core::wdtPause();
  });
  ArduinoOTA.onEnd([]() { Core::wdtResume(); });
  ArduinoOTA.onError([](ota_error_t) { Core::wdtResume(); });
  ArduinoOTA.begin();
  arduinoOtaStarted = true;
}

static void startServer() {
  if (serverStarted) return;
  static const char* headers[] = {"Origin"};
  server.collectHeaders(headers, 1);
  server.on("/", HTTP_GET, []() {
    server.sendHeader("Cache-Control", "no-cache");
    server.send_P(200, "text/html; charset=utf-8", RESCUE_PAGE);
  });
  server.on("/api/state", HTTP_GET, handleState);
  server.on("/api/info", HTTP_GET, handleInfo);
  server.on("/api/journal", HTTP_GET, handleJournal);
  server.on("/api/command", HTTP_POST, handleCommandPost);
  server.on("/api/command", HTTP_GET, handleCommandGet);
  server.on("/api/wifi/scan", HTTP_GET, handleWifiScan);
  server.on("/api/wifi", HTTP_POST, handleWifiSave);
  server.on("/api/online", HTTP_POST, handleOnline);
  server.on("/api/mesh", HTTP_POST, handleMeshSave);
  server.on("/api/mesh", HTTP_GET, handleMeshGet);
  server.on("/api/modules", HTTP_GET, handleModules);
  server.on("/api/modules", HTTP_POST, handleModulesPost);
  server.on("/api/modules/op", HTTP_GET, handleModulesOp);
  server.on("/api/identity", HTTP_POST, handleIdentity);
  server.on("/api/role", HTTP_POST, handleRole);
  server.on("/api/ap", HTTP_POST, handleApSave);
  server.on("/api/reboot", HTTP_POST, handleReboot);
  server.on("/api/factory-reset", HTTP_POST, handleFactoryReset);
  server.on("/api/ota", HTTP_POST, handleOtaDone, handleOtaUpload);
  server.onNotFound(handleNotFound);
  server.begin();
  ws.begin();
  serverStarted = true;
}

static void startAp(bool rescue) {
  WiFi.mode(WIFI_AP_STA);
  char ssid[33];
  apSsid(ssid, sizeof(ssid));
  const char* password = apPassword();
  // Meme canal que la liaison ESP-NOW (une seule radio).
  WiFi.softAP(ssid, password, MeshLink::channel());
  apOn = true;
  rescueAp = rescue;
  startArduinoOta();
  Serial.printf("Point d'acces local%s: %s (canal %u) - http://%s\n", rescue ? " (secours)" : "", ssid,
                MeshLink::channel(), WiFi.softAPIP().toString().c_str());
}

static void stopAp() {
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  apOn = false;
  rescueAp = false;
}

void begin() {
  loadApConfig();
  startServer();
  if (S.apEnabled) startAp(false);
}

// Choix explicite (ecran, portail, application) : toujours respecte. Fermer
// suspend aussi le point d'acces de secours jusqu'au prochain demarrage.
void setAp(bool on) {
  S.apEnabled = on;
  settingsSave();
  apHeldClosed = !on;
  if (on == apOn) {
    rescueAp = false;
    return;
  }
  if (on) startAp(false);
  else stopAp();
  Serial.printf("Point d'acces %s a la demande.\n", on ? "ouvert" : "ferme");
}

bool apClosedByUser() { return apHeldClosed; }

String apName() {
  char ssid[33];
  apSsid(ssid, sizeof(ssid));
  return String(ssid);
}

String apKey() { return String(apPassword()); }

String ip() { return apOn ? WiFi.softAPIP().toString() : String("-"); }
int clients() { return apOn ? WiFi.softAPgetStationNum() : 0; }

// MASTER sans Wi-Fi pendant 2 min (ou jamais configure) : le point d'acces de
// secours s'ouvre pour qu'on puisse le reconfigurer depuis le portail.
static void rescueApWatch(uint32_t now) {
  if (apHeldClosed) return;  // ferme a la demande : pas de reouverture automatique
  if (!Identity::configured()) {
    // Couveuse neuve : point d'acces ouvert pour l'assistant d'installation.
    if (!apOn) startAp(true);
    return;
  }
  if (!Identity::isMaster()) {
    // SLAVE sans cle reseau : injoignable autrement, son point d'acces de
    // secours s'ouvre pour qu'on lui donne la cle de l'installation.
    if (!apOn && !MeshLink::keyConfigured()) startAp(true);
    return;
  }
  const bool up = WiFi.status() == WL_CONNECTED;
  if (up) {
    wifiDownSince = 0;
    if (!wifiUpSince) wifiUpSince = now ? now : 1;
    startArduinoOta();
    if (rescueAp && !S.apEnabled && now - wifiUpSince > RESCUE_AP_CLOSE_MS && WiFi.softAPgetStationNum() == 0) {
      Serial.println("Wi-Fi retabli : fermeture du point d'acces de secours.");
      stopAp();
    }
  } else {
    wifiUpSince = 0;
    if (!wifiDownSince) wifiDownSince = now ? now : 1;
    if (!apOn && (!WifiConfig::configured() || now - wifiDownSince > RESCUE_AP_AFTER_MS)) startAp(true);
  }
}

void scheduleRestart(uint32_t delayMs) {
  restartAt = millis() + (delayMs ? delayMs : 1);
  if (!restartAt) restartAt = 1;
}

bool onlineTrying() { return onlineSince != 0 || onlineJoinedAt != 0; }

// Suivi du passage en ligne (voir handleOnline).
static void onlineUpdate(uint32_t now) {
  if (onlineJoinedAt) {
    if (now - onlineJoinedAt < ONLINE_APPLY_MS) return;
    onlineJoinedAt = 0;
    if (onlineBecomeMaster) {
      MeshLink::ensureKey();
      if (const char* error = MeshLink::setOwnRole(true)) {  // redemarre en MASTER
        Serial.printf("Passage en ligne: role MASTER impossible (%s)\n", error);
        onlineState = "failed";
      }
    }
    return;
  }
  if (!onlineSince) return;
  if (WiFi.status() == WL_CONNECTED) {
    onlineSince = 0;
    onlineJoinedAt = now ? now : 1;
    onlineState = "ok";
    Serial.printf("Passage en ligne: Wi-Fi joint (%s)\n", WiFi.localIP().toString().c_str());
  } else if (now - onlineSince > ONLINE_TRY_MS) {
    onlineSince = 0;
    onlineState = "failed";
    Serial.println("Passage en ligne: Wi-Fi injoignable, role inchange");
    if (!Identity::isMaster()) {  // reste hors ligne : radio rendue au reseau des couveuses
      WiFi.setAutoReconnect(false);
      WiFi.disconnect(false, false);
    }
  }
}

void scheduleFactoryReset(uint32_t delayMs) {
  factoryResetPending = true;
  scheduleRestart(delayMs);
}

// Efface ce que l'utilisateur a configure. Conserves : le numero de la
// couveuse et sa cle de synchronisation (son identite en ligne, comme une
// adresse MAC : elle reste dans le compte qui l'a ajoutee) et la calibration
// de l'ecran tactile (propre au materiel).
static void factoryWipe() {
  MeshLink::Guard guard;  // ni journal ni organisation modifies pendant l'effacement
  static const char* const CLEARED[] = {"couv", "alarm", "wifi", AP_NS, "meshorg", "meshcfg", "mesh"};
  Preferences p;
  for (const char* ns : CLEARED) {
    if (p.begin(ns, false)) {
      p.clear();
      p.end();
    }
  }
  if (p.begin("ident", false)) {  // role et nom ; numero et cle gardes
    p.remove("role");
    p.remove("name");
    p.end();
  }
  WiFi.disconnect(false, true);  // identifiants Wi-Fi gardes par le pilote
  LittleFS.end();
  LittleFS.format();             // journal des mesures
  Serial.println("Remise a l'etat d'usine effectuee");
}

void update() {
  const uint32_t now = millis();
  onlineUpdate(now);
  if (restartAt && (int32_t)(now - restartAt) >= 0) {
    outputsOff();
    if (factoryResetPending) factoryWipe();
    ESP.restart();
  }
  if (apRestartAt && (int32_t)(now - apRestartAt) >= 0) {
    apRestartAt = 0;
    if (apOn) {  // nouveau nom / mot de passe : les clients doivent se reconnecter
      const bool rescue = rescueAp;
      WiFi.softAPdisconnect(false);
      startAp(rescue);
    }
  }
  rescueApWatch(now);
  server.handleClient();
  ws.loop();
  if (arduinoOtaStarted) ArduinoOTA.handle();
  if (now - lastPush >= 2000 && ws.connectedClients() > 0) {
    lastPush = now;
    if (MeshLink::statusJson(buffer, sizeof(buffer))) ws.broadcastTXT(buffer);
  }
}

}  // namespace Net
