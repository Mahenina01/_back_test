// Portail de secours : page web complete servie par la couveuse (http://192.168.4.1/).
// Utilisable sans application ni Internet : etat, commandes, Wi-Fi, organisation
// MASTER/SLAVE, mise a jour, diagnostic, maintenance. Modifier directement ici.
#include "rescue_page.h"

const char RESCUE_PAGE[] PROGMEM = R"portail(<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Portail de secours · Couveuse</title>
<link rel="icon" href="data:,">
<style>
:root{--bg:#fffbeb;--card:#fff;--ink:#282118;--soft:#6e6153;--line:#f5e8b2;--brand:#ffd60a;--ok:#39704a;--okb:#e6f0e8;--warn:#b25e12;--warnb:#fbefe2;--crit:#b33a2e;--critb:#f9e5e2}
*{box-sizing:border-box}
body{margin:0;font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--ink)}
header{background:var(--card);border-bottom:1px solid var(--line);padding:12px 16px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
header b{font-size:17px}
.logo{width:34px;height:34px;border-radius:9px;background:var(--brand);display:grid;place-items:center;font-weight:700}
nav{display:flex;gap:4px;overflow-x:auto;padding:8px 12px;background:var(--card);border-bottom:1px solid var(--line);position:sticky;top:0;z-index:2}
nav a{padding:8px 12px;border-radius:8px;color:var(--soft);text-decoration:none;white-space:nowrap;font-weight:500}
nav a.on{background:#fdf1cc;color:var(--ink)}
main{max-width:860px;margin:0 auto;padding:16px}
section{display:none}section.on{display:block}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:14px}
h2{font-size:16px;margin:0 0 10px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.m{border:1px solid var(--line);border-radius:10px;padding:10px}
.m small{display:block;color:var(--soft);font-size:12px}
.m b{font-size:22px;font-variant-numeric:tabular-nums}
dl{margin:0;display:grid;grid-template-columns:auto 1fr;gap:6px 14px}
dt{color:var(--soft)}dd{margin:0;text-align:right;font-variant-numeric:tabular-nums;word-break:break-all}
.b{display:inline-block;padding:1px 8px;border-radius:99px;font-size:12px;font-weight:600}
.ok{background:var(--okb);color:var(--ok)}.warn{background:var(--warnb);color:var(--warn)}.crit{background:var(--critb);color:var(--crit)}.idle{background:#efebe4;color:var(--soft)}
label{display:block;font-weight:500;margin:10px 0 4px}
input,select{width:100%;padding:10px;border:1px solid #d6ccbd;border-radius:8px;font:inherit;background:#fff;color:var(--ink)}
button{padding:10px 16px;border-radius:8px;border:1px solid #d6ccbd;background:#fff;font:inherit;font-weight:600;cursor:pointer;min-height:42px}
button.p{background:var(--ink);color:#fff;border-color:var(--ink)}
button.d{background:var(--crit);color:#fff;border-color:var(--crit)}
button:disabled{opacity:.5;cursor:default}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:12px}
.note{color:var(--soft);font-size:13px}
.msg{margin-top:10px;padding:10px;border-radius:8px;display:none}
.msg.on{display:block}
.node{border:1px solid var(--line);border-radius:10px;padding:10px;margin-top:8px}
.node.off{opacity:.65}
.node .grid{grid-template-columns:repeat(auto-fit,minmax(118px,1fr))}
ul.nets{list-style:none;padding:0;margin:8px 0 0;max-height:260px;overflow:auto;border:1px solid var(--line);border-radius:8px}
ul.nets li{padding:10px;border-bottom:1px solid var(--line);cursor:pointer;display:flex;justify-content:space-between}
ul.nets li:hover{background:#fdf6e0}
progress{width:100%;height:12px;margin-top:10px}
code{font-family:ui-monospace,Menlo,monospace;font-size:13px}
.dlg{position:fixed;inset:0;z-index:20;background:rgba(40,33,24,.45);display:grid;place-items:center;padding:16px}
.dlg[hidden]{display:none}
.dlg .box{background:var(--card);border-radius:14px;max-width:420px;width:100%;padding:20px;box-shadow:0 18px 40px rgba(0,0,0,.25);animation:pop .15s ease-out}
.dlg h3{margin:0 0 6px;font-size:17px}.dlg p{margin:0;color:var(--soft)}
.dlg .row{justify-content:flex-end;margin-top:18px}
@keyframes pop{from{opacity:0;transform:translateY(6px) scale(.98)}to{opacity:1;transform:none}}
.toasts{position:fixed;right:12px;bottom:12px;left:12px;z-index:30;display:flex;flex-direction:column;align-items:flex-end;gap:8px;pointer-events:none}
.toast{pointer-events:auto;max-width:380px;background:var(--card);border:1px solid var(--line);border-left:4px solid var(--soft);border-radius:10px;padding:10px 14px;box-shadow:0 8px 24px rgba(0,0,0,.15);animation:pop .15s ease-out}
.toast.ok{border-left-color:var(--ok)}.toast.warn{border-left-color:var(--warn)}.toast.crit{border-left-color:var(--crit)}
.dd{position:relative}
.ddb{width:100%;display:flex;justify-content:space-between;align-items:center;text-align:left;font-weight:400;min-height:42px}
.ddb:after{content:'';width:8px;height:8px;border-right:2px solid var(--soft);border-bottom:2px solid var(--soft);transform:rotate(45deg);margin:-4px 2px 0 12px;flex:none}
.ddl{position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:10;list-style:none;margin:0;padding:4px;background:var(--card);border:1px solid #d6ccbd;border-radius:8px;box-shadow:0 12px 28px rgba(0,0,0,.15);max-height:280px;overflow:auto}
.ddl[hidden]{display:none}
.ddl li{padding:9px 10px;border-radius:6px;cursor:pointer}
.ddl li.a{background:#fdf6e0}.ddl li[aria-selected=true]{font-weight:600}
.ddl li[aria-selected=true]:after{content:' ✓';color:var(--ok)}
</style>
</head>
<body>
<header>
  <div class="logo" aria-hidden="true">C</div>
  <div><b>Portail de secours</b><div class="note" id="who">connexion…</div></div>
  <span id="link" class="b idle" style="margin-left:auto">…</span>
</header>
<nav aria-label="Sections">
  <a href="#etat" class="on">État</a><a href="#commandes">Commandes</a><a href="#wifi">Wi-Fi</a>
  <a href="#reseau">MASTER / SLAVE</a><a href="#ota">Mise à jour</a><a href="#diag">Diagnostic</a><a href="#maintenance">Maintenance</a>
</nav>
<main>
<section id="etat" class="on">
  <div class="card"><h2>Cette couveuse</h2><div id="live" class="grid"></div><p class="note" id="liveNote"></p></div>
  <div class="card" id="nodesCard" style="display:none"><h2>SLAVES relayés par ce MASTER</h2><div id="nodes"></div></div>
</section>

<section id="commandes">
  <div class="card">
    <h2>Envoyer une commande</h2>
    <label for="tg">Couveuse</label><select id="tg"></select>
    <label for="ac">Commande</label>
    <select id="ac">
      <option value="temp_setpoint" data-h="°C, 30 à 40">Consigne de température</option>
      <option value="hum_setpoint" data-h="%, 30 à 90">Consigne d'humidité</option>
      <option value="turn_interval" data-h="heures, 1 à 24">Intervalle de retournement</option>
      <option value="turn_auto" data-h="on / off">Retournement automatique</option>
      <option value="phase_auto" data-h="on / off">Phases automatiques</option>
      <option value="mixing_fan" data-h="on / off / auto">Ventilateur de brassage</option>
      <option value="turning_motor" data-h="aucune valeur">Retourner maintenant</option>
      <option value="pump" data-h="on / off">Pompe à eau</option>
      <option value="debug_led" data-h="on / off">LED de diagnostic</option>
    </select>
    <label for="va">Valeur <span class="note" id="vh"></span></label><input id="va" autocomplete="off">
    <div class="row"><button class="p" id="send">Envoyer</button></div>
    <div class="msg" id="cmdMsg" role="status"></div>
    <p class="note">Une commande n'est indiquée « exécutée » qu'après confirmation de la couveuse.</p>
  </div>
</section>

<section id="wifi">
  <div class="card">
    <h2>Wi-Fi du MASTER</h2>
    <dl id="wifiState"></dl>
    <div id="wifiForm">
      <div class="row"><button id="scan">Rechercher les réseaux</button><span class="note">La recherche peut interrompre la radio quelques secondes.</span></div>
      <ul class="nets" id="nets" hidden></ul>
      <label for="ssid">Nom du réseau (SSID)</label><input id="ssid" maxlength="32" autocomplete="off">
      <label for="pwd">Mot de passe</label><input id="pwd" type="password" maxlength="63" autocomplete="off">
      <div class="row"><button class="p" id="wifiSave">Enregistrer et se connecter</button></div>
      <div class="msg" id="wifiMsg" role="status"></div>
      <p class="note">Le point d'accès de la couveuse reste ouvert pendant la tentative. En cas d'échec, il se rouvre automatiquement au bout de 2 minutes.</p>
    </div>
  </div>
</section>

<section id="reseau">
  <div class="card">
    <h2>Identité de cette couveuse</h2>
    <dl id="idState"></dl>
    <label for="nm">Nom (24 caractères)</label><input id="nm" maxlength="24" autocomplete="off">
    <div class="row"><button class="p" id="nmSave">Enregistrer le nom</button></div>
    <label for="cid">Remplacer le CLOUD_INCUBATOR_ID (UUID d'une couveuse existante)</label><input id="cid" autocomplete="off" spellcheck="false" placeholder="xxxxxxxx-xxxx-4xxx-xxxx-xxxxxxxxxxxx">
    <div class="row"><button id="cidSave">Remplacer</button><button id="cidGen">Générer un nouvel ID</button><button id="roleSw">Changer de rôle</button><button id="roleSl" style="display:none">Configurer en SLAVE</button></div>
    <div class="msg" id="idMsg" role="status"></div>
    <p class="note">L'identifiant désigne la couveuse partout (MASTER, SLAVES, Cloud). Identifiant et rôle s'appliquent au redémarrage ; un MASTER peut fonctionner sans SLAVE.</p>
  </div>
  <div class="card" id="orgCard">
    <h2>Couveuses de l'installation</h2>
    <div id="org"><p class="note">Chargement…</p></div>
    <div class="msg" id="orgMsg" role="status"></div>
    <p class="note">Seules les couveuses détectées par radio (même clé d'installation) peuvent être associées. « Identifier » fait biper la couveuse visée.</p>
  </div>
  <div class="card">
    <h2>Clés</h2>
    <dl id="meshState"></dl>
    <label for="mk">Clé réseau de l'installation (64 caractères hexadécimaux)</label><input id="mk" autocomplete="off" spellcheck="false" placeholder="vide = clé du firmware">
    <div class="row"><button class="p" id="meshSave">Enregistrer</button><button id="meshGen">Générer une clé</button></div>
    <div class="msg" id="meshMsg" role="status"></div>
    <p class="note">Même clé réseau (même empreinte) sur toutes les couveuses d'une installation. Appliqué au prochain redémarrage ; les mesures sont conservées.</p>
  </div>
</section>

<section id="ota">
  <div class="card">
    <h2>Mise à jour du firmware</h2>
    <p id="otaState" class="note"></p>
    <label for="bin">Fichier firmware (.bin)</label><input id="bin" type="file" accept=".bin,application/octet-stream">
    <div class="row"><button class="p" id="otaSend">Téléverser et redémarrer</button></div>
    <progress id="otaProg" max="100" value="0" hidden></progress>
    <div class="msg" id="otaMsg" role="status"></div>
    <p class="note">Pendant le téléversement (~30 s), le chauffage, l'humidificateur et le moteur sont coupés. Un seul firmware pour les deux rôles (<code>.pio/build/master/firmware.bin</code>) : le rôle et l'identité sont conservés. L'image est vérifiée avant d'être activée ; en cas d'échec, l'ancien firmware reste en place.</p>
  </div>
</section>

<section id="diag">
  <div class="card"><h2>Couveuse</h2><dl id="diagInfo"></dl></div>
  <div class="card"><h2>Capteurs et équipements</h2><dl id="diagSensors"></dl></div>
  <div class="card">
    <h2>Journal des mesures</h2><dl id="diagJournal"></dl>
    <div class="row"><button id="journalDl">Télécharger le journal (JSON)</button></div>
    <div class="msg" id="journalMsg" role="status"></div>
  </div>
</section>

<section id="maintenance">
  <div class="card">
    <h2>Point d'accès de la couveuse</h2>
    <p class="note" id="apState"></p>
    <div class="row"><button id="apOn">Laisser toujours ouvert</button><button id="apOff">Fermer (accès par le Wi-Fi local uniquement)</button></div>
    <div class="msg" id="apMsg" role="status"></div>
  </div>
  <div class="card">
    <h2>Redémarrer la couveuse</h2>
    <p class="note">La régulation reprend automatiquement au démarrage avec les réglages enregistrés.</p>
    <div class="row"><button class="d" id="reboot">Redémarrer</button></div>
    <div class="msg" id="rebootMsg" role="status"></div>
  </div>
  <div class="card">
    <h2>Remise à l'état d'usine</h2>
    <p class="note">Efface le rôle MASTER/SLAVE, le nom, le Wi-Fi, le point d'accès, les réglages d'incubation, les alarmes et le journal des mesures. La couveuse redémarre « A CONFIGURER », prête pour l'assistant. Son identifiant et la calibration de l'écran sont conservés.</p>
    <div class="row"><button class="d" id="factory">Remettre à l'état d'usine</button></div>
    <div class="msg" id="factoryMsg" role="status"></div>
  </div>
  <div class="card">
    <h2>Mot de passe de maintenance</h2>
    <p class="note">Inutile ici : connecté au point d'accès de la couveuse, aucun mot de passe n'est demandé. Il n'est exigé que par le Wi-Fi de la ferme et pour la mise à jour. Utilisateur <code>admin</code>, conservé seulement dans cet onglet.</p>
    <div class="row"><button id="forget">Oublier le mot de passe</button></div>
  </div>
</section>
</main>
<div class="dlg" id="dlg" role="dialog" aria-modal="true" aria-labelledby="dlgT" hidden>
  <div class="box">
    <h3 id="dlgT"></h3><p id="dlgM"></p>
    <input id="dlgIn" type="password" autocomplete="current-password" hidden style="margin-top:12px">
    <div class="row"><button id="dlgNo">Annuler</button><button class="p" id="dlgOk">Confirmer</button></div>
  </div>
</div>
<div class="toasts" id="toasts" aria-live="polite"></div>
<script>
var $=function(id){return document.getElementById(id)},S=null,I=null;
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function num(v,d,u){return v==null?'—':Number(v).toFixed(d).replace('.',',')+(u||'')}
function mac(h){return h?h.match(/../g).join(':'):'—'}
function sid(u){return u?String(u).slice(0,8):'—'}
function nm(n){return esc(n.name||('Couveuse '+sid(n.id).slice(0,4)))}
function dur(s){if(s==null)return'—';var h=Math.floor(s/3600),m=Math.floor(s%3600/60);return h?h+' h '+(m<10?'0':'')+m+' min':m+' min '+(s%60)+' s'}
function badge(t,c){return'<span class="b '+c+'">'+esc(t)+'</span>'}
// Notification en bas de l'écran (remplace alert).
function toast(t,c){var e=document.createElement('div');e.className='toast '+(c||'idle');e.setAttribute('role',c=='crit'?'alert':'status');e.textContent=t;$('toasts').appendChild(e);
setTimeout(function(){e.remove()},c=='crit'?8000:4500)}
function msg(id,t,c){var e=$(id);e.className='msg on '+(c||'idle');e.textContent=t;if(c=='ok'||c=='crit')toast(t,c)}
// Fenêtre de confirmation (remplace confirm et prompt) : renvoie une promesse,
// true / false, ou le texte saisi (null si annulé) avec o.input.
var dlgDone=null;
function ask(o){return new Promise(function(res){var d=$('dlg'),inp=$('dlgIn'),ok=$('dlgOk'),back=document.activeElement;
$('dlgT').textContent=o.title||'Confirmer';$('dlgM').textContent=o.text||'';ok.textContent=o.ok||'Confirmer';ok.className=o.danger?'d':'p';
inp.hidden=!o.input;inp.value='';d.hidden=false;(o.input?inp:ok).focus();
dlgDone=function(v){d.hidden=true;dlgDone=null;if(back&&back.focus)back.focus();res(o.input?(v?inp.value:null):v)}})}
$('dlgOk').onclick=function(){if(dlgDone)dlgDone(true)};$('dlgNo').onclick=function(){if(dlgDone)dlgDone(false)};
$('dlg').onclick=function(e){if(e.target==this&&dlgDone)dlgDone(false)};
addEventListener('keydown',function(e){if(!dlgDone)return;if(e.key=='Escape'){e.preventDefault();dlgDone(false)}else if(e.key=='Enter'&&document.activeElement!=$('dlgNo')){e.preventDefault();dlgDone(true)}});
// Confirmation puis action.
function sure(o,fn){ask(o).then(function(v){if(v)fn()})}
// Liste déroulante (remplace select) : le select reste la source des valeurs.
function dd(id){var s=$(id),w=document.createElement('div'),b=document.createElement('button'),l=document.createElement('ul'),act=-1;
w.className='dd';s.parentNode.insertBefore(w,s);w.appendChild(s);s.hidden=true;b.type='button';b.className='ddb';b.id=id+'B';b.setAttribute('aria-haspopup','listbox');
l.className='ddl';l.setAttribute('role','listbox');l.hidden=true;w.appendChild(b);w.appendChild(l);
var lab=document.querySelector('label[for="'+id+'"]');if(lab)lab.setAttribute('for',b.id);
function mark(){[].forEach.call(l.children,function(li,i){li.className=i==act?'a':''});if(l.children[act])l.children[act].scrollIntoView({block:'nearest'})}
function pick(i){if(i<0||i>=s.options.length)return;s.selectedIndex=i;close();sync();if(s.onchange)s.onchange()}
function open(){act=s.selectedIndex;l.hidden=false;b.setAttribute('aria-expanded','true');mark()}
function close(){l.hidden=true;b.setAttribute('aria-expanded','false')}
function sync(){var o=s.options[s.selectedIndex];b.textContent=o?o.text:'—';
l.innerHTML=[].map.call(s.options,function(x,i){return'<li role="option" data-i="'+i+'" aria-selected="'+(i==s.selectedIndex)+'">'+esc(x.text)+'</li>'}).join('');if(!l.hidden)mark()}
b.onclick=function(){l.hidden?open():close()};
l.onclick=function(e){var li=e.target.closest('li');if(li)pick(+li.dataset.i)};
b.onkeydown=function(e){var n=s.options.length;if(e.key=='ArrowDown'||e.key=='ArrowUp'){e.preventDefault();if(l.hidden)open();act=(act+(e.key=='ArrowDown'?1:n-1))%n;mark()}
else if((e.key=='Enter'||e.key==' ')&&!l.hidden){e.preventDefault();pick(act)}else if(e.key=='Escape'&&!l.hidden){e.preventDefault();close()}};
document.addEventListener('click',function(e){if(!w.contains(e.target))close()});
s.ddSync=sync;sync()}
function rows(id,list){$(id).innerHTML=list.map(function(r){return'<dt>'+esc(r[0])+'</dt><dd>'+r[1]+'</dd>'}).join('')}
// Navigation par onglets
function tab(){var h=location.hash.slice(1)||'etat';[].forEach.call(document.querySelectorAll('section'),function(s){s.className=s.id==h?'on':''});
[].forEach.call(document.querySelectorAll('nav a'),function(a){a.className=a.getAttribute('href')=='#'+h?'on':''})}
addEventListener('hashchange',tab);tab();
// Authentification de maintenance (en-tete explicite, jamais de dialogue navigateur).
// Par le point d'acces de la couveuse : aucun mot de passe. Il n'est demande que
// si la couveuse le refuse (acces par le Wi-Fi de la ferme).
function pw(){return sessionStorage.getItem('pw')}
function askPw(){return ask({title:'Mot de passe de maintenance',text:'Utilisateur admin. Il reste enregistré dans cet onglet uniquement.',ok:'Valider',input:true}).then(function(p){if(p)sessionStorage.setItem('pw',p);return p})}
function api(path,body,retry){var h={};if(body){var p=pw();if(p)h.Authorization='Basic '+btoa('admin:'+p)}
return fetch(path,{method:body?'POST':'GET',headers:h,body:body?new URLSearchParams(body):undefined}).then(function(r){return r.json().catch(function(){return{}}).then(function(j){
if(r.status==401&&body&&!retry){sessionStorage.removeItem('pw');return askPw().then(function(p){if(p)return api(path,body,true);throw new Error('Mot de passe de maintenance requis.')})}
if(!r.ok)throw new Error(j.error||('Erreur '+r.status));return j})})}
$('factory').onclick=function(){sure({title:'Remettre à l’état d’usine ?',text:'Tous les réglages de la couveuse seront effacés.',ok:'Continuer',danger:true},function(){
sure({title:'Effacement définitif',text:'Cette action ne peut pas être annulée. Confirmer l’effacement ?',ok:'Tout effacer',danger:true},function(){
api('/api/factory-reset',{confirm:'1'}).then(function(){msg('factoryMsg','Effacement… la couveuse redémarre en couveuse neuve.','ok')}).catch(function(e){msg('factoryMsg',e.message,'crit')})})})};
$('forget').onclick=function(){sessionStorage.removeItem('pw');toast('Mot de passe oublié.','ok')};
// Etat
function liveCards(l){if(!l)return'<p class="note">Pas encore de mesure.</p>';
var t=l.sensor_fault?badge('Sonde en défaut','crit'):(l.temp_high_alarm?badge('Trop chaud','crit'):(l.temp_low_alarm?badge('Trop froid','warn'):badge('Normal','ok')));
return'<div class="m"><small>Température</small><b>'+num(l.temperature,1,' °C')+'</b><br><small>consigne '+num(l.target_temperature,1,' °C')+' '+t+'</small></div>'+
'<div class="m"><small>Humidité</small><b>'+num(l.humidity,0,' %')+'</b><br><small>consigne '+num(l.target_humidity,0,' %')+'</small></div>'+
'<div class="m"><small>Chauffage</small><b>'+num(l.heating_pwm,0,' %')+'</b><br><small>'+(l.heater_on?'en chauffe':'à l’arrêt')+'</small></div>'+
'<div class="m"><small>Retournement</small><b>'+(l.turn_auto?'auto':'manuel')+'</b><br><small>'+(l.motor_fault?badge('Défaut moteur','crit'):(l.turn_auto?'toutes les '+l.turn_interval_h+' h':''))+'</small></div>'}
function equip(l){return[['Ventilateur',l.mixing_fan_on?badge('Marche','ok'):badge('Arrêt','idle')],['Humidificateur',l.humidifier_on?badge('Marche','ok'):badge('Arrêt','idle')],
['Pompe',l.pump_on?badge('Marche','ok'):badge('Arrêt','idle')],['Niveau d’eau',l.water_level_empty?badge('Vide','crit'):(l.water_level_low?badge('Bas','warn'):badge('Correct','ok'))],
['Moteur',l.motor_fault?badge('Défaut','crit'):(l.motor_running?badge('En mouvement','ok'):badge('Au repos','idle'))],['Sonde',l.sensor_fault?badge('En défaut','crit'):badge('OK','ok')],
['Jour d’incubation',esc(l.incubation_day)],['Phase',l.phase_auto?'automatique ('+esc(l.phase)+')':'manuelle'],['Heure de la couveuse',l.device_time?new Date(l.device_time*1000).toLocaleString('fr-FR'):'non réglée']]}
function rn(r){return r=='master'?'MASTER':r=='slave'?'SLAVE':'À CONFIGURER'}
function show(j){S=j;$('who').textContent=rn(j.role)+' · '+(j.name||'')+' · '+(j.number?esc(j.number):'ID '+sid(j.id))+' · firmware '+j.fw;
$('link').className='b '+(j.cloud?'ok':'warn');$('link').textContent=j.cloud?'Serveur joignable':'Hors ligne (fonctionnement local)';
$('live').innerHTML=liveCards(j.live);
$('liveNote').textContent=j.role=='slave'?(j.assigned?('MASTER « '+(j.master_name||sid(j.master_id))+' » : '+(j.master_reachable?'joignable':'injoignable — la couveuse continue seule')):'Aucun MASTER : couveuse autonome.'):'';
var tg=$('tg'),sel=tg.value,o='<option value="">Cette couveuse</option>';
if(j.nodes&&j.nodes.length){$('nodesCard').style.display='';$('nodes').innerHTML=j.nodes.map(function(n){o+='<option value="'+esc(n.id)+'">SLAVE '+nm(n)+'</option>';
return'<div class="node'+(n.online?'':' off')+'"><b>SLAVE '+nm(n)+'</b> <code>'+sid(n.id)+'</code> '+(n.online?badge('Relayé','ok'):badge('Injoignable depuis '+dur(n.last_seen_s),'warn'))+(n.pending?' <span class="note">'+n.pending+' mesures à transmettre</span>':'')+
(n.online&&n.live?'<div class="grid" style="margin-top:8px">'+liveCards(n.live)+'</div>':'')+'</div>'}).join('')}else if(j.role=='master'){$('nodesCard').style.display='';$('nodes').innerHTML='<p class="note">Aucun SLAVE : associez des couveuses dans l’onglet MASTER / SLAVE.</p>'}
tg.innerHTML=o;tg.value=sel;if(tg.selectedIndex<0)tg.selectedIndex=0;if(tg.ddSync)tg.ddSync();
if(j.live)rows('diagSensors',equip(j.live));
rows('diagJournal',[['Mesures conservées',j.journal.count],['À transmettre au serveur',j.journal.pending],['Perdues (journal plein)',j.journal.lost?badge(j.journal.lost,'warn'):'0']])}
function info(){return api('/api/info').then(function(i){I=i;
rows('wifiState',i.role=='slave'?[['Rôle','SLAVE : pas de Wi-Fi, liaison par le MASTER']]:[['Réseau enregistré',i.wifi.configured?esc(i.wifi.ssid):badge('Aucun','warn')],['État',i.wifi.connected?badge('Connecté','ok'):badge('Déconnecté','crit')],['Adresse IP',i.wifi.ip||'—'],['Signal',i.wifi.connected?i.wifi.rssi+' dBm':'—']]);
$('wifiForm').style.display=i.role=='slave'?'none':'';
rows('meshState',[['Radio ESP-NOW',i.mesh.radio?badge('Active · canal '+i.mesh.channel,'ok'):badge('Coupée (clé absente)','crit')],['Clé réseau',i.mesh.key=='absente'?badge('Absente','crit'):'définie par le '+esc(i.mesh.key)],['Empreinte de la clé',i.mesh.fingerprint?'<code>'+esc(i.mesh.fingerprint)+'</code>':'—'],
['En ligne',i.cloud?({online:badge('Dans un compte','ok'),waiting:badge('En attente d’ajout à un compte','warn'),connecting:badge('Serveur pas encore joint','idle'),'no-internet':badge('Wi-Fi sans accès à Internet','warn'),refused:badge('Numéro refusé par le serveur','crit')}[i.cloud.state]||badge('Non','idle')):'—']]);
rows('idState',[['Rôle',badge(rn(i.role),i.role=='master'?'ok':i.role=='slave'?'idle':'warn')],['Nom',esc(i.name)],['Numéro','<code>'+esc(i.number||'—')+'</code>'],['CLOUD_INCUBATOR_ID','<code>'+esc(i.id)+'</code> ('+esc(i.id_source)+')'],['Redémarrage nécessaire',i.restart_pending?badge('Oui','warn'):'non']]);
if(document.activeElement!=$('nm'))$('nm').value=i.name||'';
var nw=i.role=='unconfigured';$('roleSw').textContent=nw?'Configurer en MASTER':i.role=='master'?'Passer en SLAVE':'Passer en MASTER';$('roleSl').style.display=nw?'':'none';
$('otaState').innerHTML=i.maintenance.http_ota?'Mise à jour par le portail '+badge('Activée','ok'):'Mise à jour par le portail '+badge('Désactivée','warn')+' : définissez <code>MAINTENANCE_PASSWORD</code> (ou <code>OTA_PASSWORD</code>) dans <code>include/secrets.h</code> puis reflashez par USB. Le mot de passe par défaut ne protège pas suffisamment.';
$('otaSend').disabled=!i.maintenance.http_ota;
$('apState').innerHTML='Point d’accès <code>'+esc(i.ap.ssid)+'</code> : '+(i.ap.on?badge(i.ap.rescue?'Ouvert (secours automatique)':'Ouvert','ok')+' · '+i.ap.clients+' appareil(s)':badge('Fermé','idle'));
rows('diagInfo',[['CLOUD_INCUBATOR_ID','<code>'+esc(i.id)+'</code>'],['Adresse interne (ESP-NOW)',mac(i.hw)],['Rôle',rn(i.role)],['Firmware',esc(i.fw)],['Puce',esc(i.chip)],['SDK',esc(i.sdk)],['Allumé depuis',dur(i.uptime_s)],['Dernier redémarrage',esc(i.reset_reason)],
['Mémoire libre',Math.round(i.heap_free/1024)+' Ko (min. '+Math.round(i.heap_min/1024)+' Ko)'],['Firmware / place OTA',Math.round(i.sketch_size/1024)+' Ko / '+Math.round(i.sketch_free/1024)+' Ko'],
['Mot de passe de maintenance',i.maintenance.default_password?badge('Par défaut','warn'):badge('Personnalisé','ok')]])}).catch(function(){})}
function state(){fetch('/api/state').then(function(r){return r.json()}).then(show).catch(function(){$('link').className='b crit';$('link').textContent='Couveuse injoignable'})}
state();setInterval(info,10000);
var ws;function live(){ws=new WebSocket('ws://'+location.hostname+':'+((I&&I.ws_port)||81));ws.onmessage=function(e){try{show(JSON.parse(e.data))}catch(x){}};
ws.onclose=function(){setTimeout(function(){state();live()},3000)}}info().then(live);
// Commandes
dd('tg');dd('ac');
$('ac').onchange=function(){$('vh').textContent='('+this.selectedOptions[0].dataset.h+')'};$('ac').onchange();
function poll(id,n){fetch('/api/command?id='+id).then(function(r){return r.json()}).then(function(c){
var L={pending:'En attente',received:'Reçue par la couveuse',executing:'En cours',acknowledged:'Exécutée',failed:'Échec'};
msg('cmdMsg',(L[c.status]||c.status)+(c.detail?' — '+c.detail:''),c.status=='acknowledged'?'ok':c.status=='failed'?'crit':'idle');
if(['acknowledged','failed'].indexOf(c.status)<0){if(n>60)msg('cmdMsg','Sans réponse de la couveuse après 60 s : état inconnu.','warn');else setTimeout(function(){poll(id,n+1)},1000)}})}
$('send').onclick=function(){var a=$('ac').value,v=$('va').value.trim().replace(',','.');
fetch('/api/command',{method:'POST',body:new URLSearchParams({target:$('tg').value,actuator:a,action:a=='turning_motor'?'trigger':v})}).then(function(r){return r.json()}).then(function(c){
if(c.error){msg('cmdMsg','Refusée : '+c.error,'crit');return}msg('cmdMsg','En attente','idle');poll(c.id,0)}).catch(function(){msg('cmdMsg','Couveuse injoignable','crit')})};
// Wi-Fi
$('scan').onclick=function(){var b=this;b.disabled=true;b.textContent='Recherche…';(function go(n){api('/api/wifi/scan').then(function(j){
if(j.scanning&&n<20)return setTimeout(function(){go(n+1)},1000);b.disabled=false;b.textContent='Rechercher les réseaux';var l=$('nets');l.hidden=false;
var nets=(j.networks||[]).sort(function(a,c){return c.rssi-a.rssi});l.innerHTML=nets.length?nets.map(function(x){return'<li data-s="'+esc(x.ssid)+'"><span>'+esc(x.ssid||'(masqué)')+(x.open?' <span class="note">ouvert</span>':'')+'</span><span class="note">'+x.rssi+' dBm · canal '+x.channel+'</span></li>'}).join(''):'<li>Aucun réseau trouvé (2,4 GHz uniquement)</li>';
[].forEach.call(l.querySelectorAll('li[data-s]'),function(li){li.onclick=function(){$('ssid').value=li.dataset.s;$('pwd').focus()}})}).catch(function(e){b.disabled=false;b.textContent='Rechercher les réseaux';msg('wifiMsg',e.message,'crit')})})(0)};
$('wifiSave').onclick=function(){api('/api/wifi',{ssid:$('ssid').value,password:$('pwd').value}).then(function(){msg('wifiMsg','Enregistré. Connexion en cours… vérifiez l’état ci-dessus dans quelques secondes.','ok');setTimeout(info,6000)}).catch(function(e){msg('wifiMsg',e.message,'crit')})};
// Reseau MASTER/SLAVE
$('meshGen').onclick=function(){var a=new Uint8Array(32);crypto.getRandomValues(a);$('mk').value=[].map.call(a,function(x){return(x<16?'0':'')+x.toString(16)}).join('').toUpperCase();
msg('meshMsg','Clé générée : copiez-la, elle devra être saisie à l’identique sur chaque couveuse de l’installation.','warn')};
// Identite, role, organisation
function idDone(t){msg('idMsg',t,'ok');setTimeout(info,800)}
$('nmSave').onclick=function(){api('/api/identity',{name:$('nm').value.trim()}).then(function(){idDone('Nom enregistré.')}).catch(function(e){msg('idMsg',e.message,'crit')})};
$('cidSave').onclick=function(){var v=$('cid').value.trim().toLowerCase();if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v)){msg('idMsg','Format attendu : UUID (8-4-4-4-12).','crit');return}
sure({title:'Remplacer l’identifiant ?',text:'La couveuse sera vue comme une autre : les associations seront à refaire.',ok:'Remplacer',danger:true},function(){
api('/api/identity',{id:v}).then(function(){idDone('Identifiant enregistré : redémarrez (Maintenance) pour l’appliquer.')}).catch(function(e){msg('idMsg',e.message,'crit')})})};
$('cidGen').onclick=function(){sure({title:'Générer un nouvel identifiant ?',text:'À faire seulement si deux couveuses portent le même.',ok:'Générer'},function(){
api('/api/identity',{regenerate:'1'}).then(function(){idDone('Nouvel identifiant généré : redémarrez pour l’appliquer.')}).catch(function(e){msg('idMsg',e.message,'crit')})})};
function setRole(r){var nw=I&&I.role=='unconfigured';sure({title:nw?'Configurer en '+r.toUpperCase()+' ?':'Passer en '+r.toUpperCase()+' ?',
text:nw?'La couveuse redémarre.':r=='slave'?'Les SLAVES de ce MASTER seront libérés et la couveuse redémarre.':'La couveuse quitte son MASTER et redémarre.',ok:nw?'Configurer':'Changer de rôle'},function(){
api('/api/role',{role:r}).then(function(){msg('idMsg','Rôle enregistré : redémarrage…','ok');setTimeout(function(){location.reload()},12000)}).catch(function(e){msg('idMsg',e.message,'crit')})})}
$('roleSw').onclick=function(){setRole(I&&I.role=='master'?'slave':'master')};$('roleSl').onclick=function(){setRole('slave')};
var OPS={join:'Associer',leave:'Retirer',identify:'Identifier',promote:'Rôle MASTER'};
function opBtns(n,ops){return ops.map(function(o){return'<button data-id="'+esc(n.id)+'" data-op="'+o+'" data-as="'+(n.assigned&&!n.member?esc(n.master_name||sid(n.master_id)):'')+'">'+OPS[o]+'</button>'}).join('')}
function org(){if(location.hash!='#reseau')return;fetch('/api/modules').then(function(r){return r.json()}).then(function(m){var h='';
if(m.role=='unconfigured'){h='<p>'+badge('À configurer','warn')+' Choisissez son rôle ci-dessus, ou utilisez l’assistant « Ajouter une couveuse » de l’application.</p>'}
else if(m.role!='master'){h='<p>'+(m.assigned?'Associée au MASTER « '+esc(m.master.name||sid(m.master.id))+' » '+(m.master.reachable?badge('joint','ok'):badge('injoignable','warn'))+'. L’organisation se gère depuis ce MASTER.':'Couveuse libre : associez-la depuis un MASTER à portée.')+'</p>'}
else{h+='<h3>SLAVES de ce MASTER ('+m.members.length+'/'+m.capacity+')</h3>';
h+=m.members.length?m.members.map(function(n){return'<div class="node'+(n.online?'':' off')+'"><b>'+nm(n)+'</b> <code>'+sid(n.id)+'</code> '+(n.online?badge('En ligne','ok'):badge('Injoignable','warn'))+(n.conflict?' '+badge('ID en double','crit'):'')+
'<div class="row">'+opBtns(n,n.online?['identify','promote','leave']:['leave'])+'</div></div>'}).join(''):'<p class="note">Aucun SLAVE : ce MASTER fonctionne seul.</p>';
var d=m.detected.filter(function(n){return!n.member});h+='<h3>Détectées à portée</h3>';
h+=d.length?d.map(function(n){var ops=n.conflict?[]:n.role=='master'?['identify']:['join','identify'].concat(n.assigned?[]:['promote']);
return'<div class="node"><b>'+nm(n)+'</b> <code>'+sid(n.id)+'</code> '+badge(n.role.toUpperCase(),n.role=='master'?'ok':'idle')+' '+
(n.conflict?badge('ID en double','crit'):n.role=='master'?'<span class="note">'+n.members+' SLAVE(S)</span>':n.assigned?badge('Associée à '+(n.master_name||sid(n.master_id)),'warn'):n.requested?badge('Association en cours','ok'):badge('Libre','idle'))+
'<div class="row">'+opBtns(n,ops)+'</div></div>'}).join(''):'<p class="note">Aucune autre couveuse détectée (allumée, à portée, même clé réseau ?).</p>'}
if(!m.key)h='<p>'+badge('Clé réseau absente','crit')+' : radio coupée, aucune détection possible.</p>'+h;
$('org').innerHTML=h}).catch(function(){})}
var ORG_ASK={leave:{title:'Retirer cette couveuse ?',text:'Elle redevient libre et continue de réguler seule.',ok:'Retirer',danger:true},
promote:{title:'Donner le rôle MASTER ?',text:'Cette couveuse redémarre en MASTER sans SLAVE.',ok:'Donner le rôle'}};
$('org').onclick=function(e){var b=e.target.closest('button[data-op]');if(!b)return;var op=b.getAttribute('data-op'),as=b.getAttribute('data-as');
var q=ORG_ASK[op]||(op=='join'&&as?{title:'Reprendre cette couveuse ?',text:'Elle est associée à « '+as+' ». La reprendre pour ce MASTER ?',ok:'Reprendre'}:null);
(q?ask(q):Promise.resolve(true)).then(function(go){if(go)orgOp(b,op)})};
function orgOp(b,op){
msg('orgMsg',OPS[op]+'…','idle');api('/api/modules',{id:b.getAttribute('data-id'),op:op}).then(function(r){if(!r.request){msg('orgMsg','Fait.','ok');org();return}
(function wait(n){fetch('/api/modules/op?request='+r.request).then(function(x){return x.json()}).then(function(s){
if(s.state=='succeeded'){msg('orgMsg',OPS[op]+' : confirmé par la couveuse.','ok');org()}else if(s.state=='failed'){msg('orgMsg',OPS[op]+' : '+s.error,'crit')}else if(n<30)setTimeout(function(){wait(n+1)},700);else msg('orgMsg','Pas de réponse de la couveuse.','crit')})})(0)})
.catch(function(e){msg('orgMsg',e.message,'crit')})}
setInterval(org,4000);addEventListener('hashchange',org);org();
$('meshSave').onclick=function(){sure({title:'Enregistrer cette configuration ?',text:'Elle sera appliquée au prochain redémarrage de la couveuse.',ok:'Enregistrer'},function(){
api('/api/mesh',{key:$('mk').value}).then(function(){msg('meshMsg','Enregistré. Redémarrez la couveuse (onglet Maintenance) pour l’appliquer.','ok')}).catch(function(e){msg('meshMsg',e.message,'crit')})})};
// OTA
$('otaSend').onclick=function(){var f=$('bin').files[0];if(!f){msg('otaMsg','Choisissez un fichier .bin','warn');return}
ask({title:'Mettre à jour le firmware ?',text:'Téléverser '+f.name+' ('+Math.round(f.size/1024)+' Ko) ? Le chauffage sera coupé pendant la mise à jour (~30 s).',ok:'Téléverser'})
.then(function(go){if(!go)return null;return pw()||askPw()}).then(function(p){if(p)otaUpload(f,p)})};
function otaUpload(f,p){
var x=new XMLHttpRequest(),fd=new FormData();fd.append('firmware',f,f.name);x.open('POST','/api/ota');x.setRequestHeader('Authorization','Basic '+btoa('admin:'+p));
$('otaProg').hidden=false;x.upload.onprogress=function(e){if(e.lengthComputable)$('otaProg').value=e.loaded*100/e.total};
x.onload=function(){var j={};try{j=JSON.parse(x.responseText)}catch(e){}if(x.status==200){msg('otaMsg','Mise à jour réussie. Redémarrage… la page se rechargera.','ok');setTimeout(function(){location.reload()},15000)}
else{if(x.status==401)sessionStorage.removeItem('pw');msg('otaMsg',j.error||('Erreur '+x.status),'crit')}};
x.onerror=function(){msg('otaMsg','Liaison interrompue pendant le téléversement. L’ancien firmware reste en place.','crit')};x.send(fd);msg('otaMsg','Téléversement…','idle')}
// Diagnostic : export du journal
$('journalDl').onclick=function(){var all=[],after=0;msg('journalMsg','Lecture du journal…','idle');(function page(){fetch('/api/journal?after='+after+'&limit=60').then(function(r){return r.json()}).then(function(j){
all=all.concat(j.records);if(j.records.length&&j.next<j.head){after=j.next;msg('journalMsg','Lecture… '+all.length+' mesures','idle');return page()}
var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({module:S&&S.hw,journal_id:j.journal_id,period_s:j.period_s,records:all})],{type:'application/json'}));
a.download='journal_'+(S?S.hw:'module')+'.json';a.click();msg('journalMsg',all.length+' mesures exportées.','ok')}).catch(function(){msg('journalMsg','Lecture impossible','crit')})})()};
// Maintenance
$('apOn').onclick=function(){api('/api/ap',{on:'1'}).then(function(){msg('apMsg','Le point d’accès restera ouvert.','ok');setTimeout(info,1000)}).catch(function(e){msg('apMsg',e.message,'crit')})};
$('apOff').onclick=function(){sure({title:'Fermer le point d’accès ?',text:'Si vous y êtes connecté, vous serez déconnecté. Il restera fermé jusqu’au prochain redémarrage (ou réouverture depuis l’écran).',ok:'Fermer',danger:true},function(){
api('/api/ap',{on:'0'}).then(function(){msg('apMsg','Point d’accès fermé.','ok')}).catch(function(e){msg('apMsg',e.message,'crit')})})};
$('reboot').onclick=function(){sure({title:'Redémarrer la couveuse ?',text:'La régulation reprend automatiquement au démarrage.',ok:'Redémarrer',danger:true},function(){
api('/api/reboot',{go:'1'}).then(function(){msg('rebootMsg','Redémarrage… reconnexion automatique.','ok');setTimeout(function(){location.reload()},12000)}).catch(function(e){msg('rebootMsg',e.message,'crit')})})};
</script>
</body>
</html>
)portail";
