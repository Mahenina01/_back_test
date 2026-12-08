// Point d'acces local et page web de la couveuse (mode hors ligne).
// Chaque module (MASTER ou SLAVE) a son propre point d'acces : on peut suivre
// et piloter la couveuse sans Internet. Sur le MASTER, la page liste aussi les
// SLAVES et permet de les piloter par ESP-NOW.
// La synchronisation avec le serveur est dans gateway_link.cpp (MASTER).
#include <ArduinoOTA.h>
#include <WebServer.h>
#include <WebSocketsServer.h>
#include <WiFi.h>

#include "config.h"
#include "core.h"
#include "mesh_link.h"
#include "net.h"
#include "settings.h"

#if __has_include("secrets.h")
#include "secrets.h"  // OTA_PASSWORD, LOCAL_AP_PASSWORD
#endif
#ifndef OTA_PASSWORD
#define OTA_PASSWORD ""
#endif
// Mot de passe WPA2 du point d'acces local (8 caracteres minimum).
#ifndef LOCAL_AP_PASSWORD
#define LOCAL_AP_PASSWORD AP_PASS
#endif

namespace Net {

bool apOn = false;

static WebServer server(80);
static WebSocketsServer ws(81);
static bool handlersSet = false;
static uint32_t lastPush = 0;
static char stateBuffer[6144];

static const char PAGE[] PROGMEM = R"HTML(<!doctype html><html lang=fr><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1"><title>Couveuse</title>
<style>body{font-family:sans-serif;background:#111;color:#eee;margin:12px}h2{margin:4px 0}
.card{background:#1d1d1d;border-radius:8px;padding:10px;margin:8px 0}.off{opacity:.55}
button,select,input{font-size:15px;margin:2px;padding:5px}small{color:#aaa}.ok{color:#6c6}.ko{color:#e77}</style>
<h2>Couveuse <small id=role></small></h2><div id=net class=card>connexion...</div><div id=list></div>
<div class=card><b>Commande</b><br><select id=tg></select>
<select id=ac><option value=temp_setpoint>Consigne temperature (C)<option value=hum_setpoint>Consigne humidite (%)
<option value=turn_interval>Intervalle retournement (h)<option value=turn_auto>Retournement auto (on/off)
<option value=phase_auto>Phases auto (on/off)<option value=mixing_fan>Ventilateur (on/off/auto)
<option value=turning_motor>Retourner maintenant (trigger)<option value=pump>Pompe (on/off)
<option value=debug_led>LED diagnostic (on/off)</select>
<input id=va size=6 placeholder=valeur><button onclick=send()>Envoyer</button><div id=res></div></div>
<script>
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function fmt(v,u){return v===null||v===undefined?'--':v+u}
function card(hw,l,title,extra){var d=document.createElement('div');d.className='card'+(l?'':' off');
d.innerHTML='<b>'+title+'</b> <small>'+esc(hw)+'</small> '+(extra||'')+(l?'<br>Temp: '+fmt(l.temperature,' C')+' (cons '+l.target_temperature+')<br>Hum: '+fmt(l.humidity,' %')+' (cons '+l.target_humidity+')<br>Chauffage: '+l.heating_pwm+' %  Ventil: '+(l.mixing_fan_on?'ON':'OFF')+'  Humid: '+(l.humidifier_on?'ON':'OFF')+'<br>Jour '+l.incubation_day+'  Retournement: '+(l.turn_auto?'auto '+l.turn_interval_h+' h':'manuel')+(l.motor_fault?' <span class=ko>DEFAUT MOTEUR</span>':'')+(l.sensor_fault?' <span class=ko>SONDE EN DEFAUT</span>':''):'<br>pas de donnees');return d}
function show(j){document.getElementById('role').textContent=j.role.toUpperCase()+' '+j.fw;
var n='Module '+esc(j.hw)+' - canal '+j.channel+' - radio '+(j.radio?'active':'<span class=ko>coupee (cle absente)</span>')+'<br>Serveur: '+(j.cloud?'<span class=ok>connecte</span>':'<span class=ko>hors ligne</span>');
if(j.role=='slave')n+='<br>MASTER: '+(j.master_reachable?'<span class=ok>'+esc(j.master)+'</span>':'<span class=ko>injoignable</span>');
n+='<br>Journal: '+j.journal.count+' mesures, '+j.journal.pending+' a transmettre'+(j.journal.lost?', <span class=ko>'+j.journal.lost+' perdues</span>':'');
document.getElementById('net').innerHTML=n;var L=document.getElementById('list');L.innerHTML='';
L.appendChild(card(j.hw,j.live,'Cette couveuse'));var opts='<option value="">Cette couveuse</option>';
(j.nodes||[]).forEach(function(x){L.appendChild(card(x.hw,x.online?x.live:null,'SLAVE',(x.online?'<span class=ok>en ligne</span>':'<span class=ko>hors ligne depuis '+x.last_seen_s+' s</span>')+(x.pending?' - '+x.pending+' mesures en attente':'')));opts+='<option value="'+esc(x.hw)+'">SLAVE '+esc(x.hw)+'</option>'});
var tg=document.getElementById('tg'),sel=tg.value;tg.innerHTML=opts;tg.value=sel}
function poll(id){fetch('/api/command?id='+id).then(function(r){return r.json()}).then(function(c){
document.getElementById('res').textContent='Etat: '+c.status+(c.detail?' ('+c.detail+')':'');
if(['acknowledged','failed'].indexOf(c.status)<0)setTimeout(function(){poll(id)},1000)})}
function send(){var b=new URLSearchParams({target:document.getElementById('tg').value,actuator:document.getElementById('ac').value,action:document.getElementById('va').value||'trigger'});
fetch('/api/command',{method:'POST',body:b}).then(function(r){return r.json()}).then(function(c){if(c.error){document.getElementById('res').textContent='Refusee: '+c.error;return}poll(c.id)})}
fetch('/api/state').then(function(r){return r.json()}).then(show);
var w=new WebSocket('ws://'+location.hostname+':81');w.onmessage=function(e){show(JSON.parse(e.data))};
w.onclose=function(){document.getElementById('net').textContent='deconnecte - rechargez la page'};
</script></html>)HTML";

static const char* statusName(core::CmdResult r) {
  switch (r) {
    case core::CmdResult::Received: return "received";
    case core::CmdResult::Executing: return "executing";
    case core::CmdResult::Succeeded: return "acknowledged";
    case core::CmdResult::Failed: return "failed";
    default: return "pending";
  }
}

static void sendJson(int code, const char* json) { server.send(code, "application/json", json); }

static void handleState() {
  if (!MeshLink::statusJson(stateBuffer, sizeof(stateBuffer))) {
    sendJson(500, "{\"error\":\"etat trop volumineux\"}");
    return;
  }
  sendJson(200, stateBuffer);
}

static void handleCommandPost() {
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

static void apSsid(char* out, size_t size) {
  const core::MacAddr& mac = MeshLink::self();
  snprintf(out, size, "%s-%02X%02X", AP_SSID, mac.b[4], mac.b[5]);  // unique par module
}

static void startAp() {
  WiFi.mode(WIFI_AP_STA);
  char ssid[32];
  apSsid(ssid, sizeof(ssid));
  const char* password = strlen(LOCAL_AP_PASSWORD) >= 8 ? LOCAL_AP_PASSWORD : AP_PASS;
  // Meme canal que la liaison ESP-NOW (une seule radio).
  WiFi.softAP(ssid, password, MeshLink::channel());
  if (!handlersSet) {
    handlersSet = true;
    server.on("/", HTTP_GET, []() { server.send_P(200, "text/html", PAGE); });
    server.on("/api/state", HTTP_GET, handleState);
    server.on("/api/command", HTTP_POST, handleCommandPost);
    server.on("/api/command", HTTP_GET, handleCommandGet);
    ArduinoOTA.setHostname(ssid);
    ArduinoOTA.setPassword(OTA_PASSWORD);
    // Le televersement bloque loop() (~30 s) : chauffage, humidificateur et
    // moteur hors tension avant, sinon ils resteraient dans leur etat courant.
    ArduinoOTA.onStart([]() {
      digitalWrite(PIN_HEATER, OUT_OFF);
      digitalWrite(PIN_HUMIDIFIER, OUT_OFF);
      digitalWrite(PIN_MOTOR_IN1, OUT_OFF);
      digitalWrite(PIN_MOTOR_IN2, OUT_OFF);
      Core::wdtPause();
    });
    ArduinoOTA.onEnd([]() { Core::wdtResume(); });
    ArduinoOTA.onError([](ota_error_t) { Core::wdtResume(); });
  }
  server.begin();
  ws.begin();
  // Sans mot de passe, n'importe quel appareil du reseau pourrait reflasher
  // le firmware qui pilote le chauffage : OTA actif seulement avec OTA_PASSWORD.
  if (OTA_PASSWORD[0]) ArduinoOTA.begin();
  else Serial.println("OTA: desactive (definir OTA_PASSWORD dans include/secrets.h).");
  apOn = true;
  Serial.printf("Point d'acces local: %s (canal %u) - http://%s\n", ssid, MeshLink::channel(),
                WiFi.softAPIP().toString().c_str());
}

static void stopAp() {
  ws.close();
  server.stop();
  if (OTA_PASSWORD[0]) ArduinoOTA.end();
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  apOn = false;
}

void begin() {
  if (S.apEnabled) startAp();
}

void setAp(bool on) {
  if (on == apOn) return;
  if (on) startAp();
  else stopAp();
  S.apEnabled = on;
  settingsSave();
}

String ip() { return apOn ? WiFi.softAPIP().toString() : String("-"); }
int clients() { return apOn ? WiFi.softAPgetStationNum() : 0; }

void update() {
  if (!apOn) return;
  server.handleClient();
  ws.loop();
  if (OTA_PASSWORD[0]) ArduinoOTA.handle();
  const uint32_t now = millis();
  if (now - lastPush >= 2000 && ws.connectedClients() > 0) {
    lastPush = now;
    if (MeshLink::statusJson(stateBuffer, sizeof(stateBuffer))) ws.broadcastTXT(stateBuffer);
  }
}

}  // namespace Net
