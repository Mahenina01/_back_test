// Simulateur d'installation ESP32 (développement et tests sans matériel).
// Reproduit l'API locale du firmware (src/net.cpp) : portail de secours, /api/state,
// /api/info, /api/journal, /api/command, organisation locale (/api/modules,
// /api/identity, /api/role, /api/online), WebSocket d'état, CORS et mot de passe
// de maintenance. Les mesures sont SIMULÉES : ne jamais l'utiliser en production.
//
// Une « radio » commune : plusieurs MASTER (un port HTTP chacun), leurs SLAVES et
// des couveuses non associées, toutes identifiées par CLOUD_INCUBATOR_ID.
//   node scripts/esp-sim.mjs [--port 8090] [--masters 2] [--slaves 2] [--free 3] [--duplicate 1]
//                            [--new 1] [--host 127.0.0.1] [--password secret-maintenance] [--ferme 1]
//                            [--plateau gauche|droite|plat]
// MASTER n : HTTP port + 2n, WebSocket port + 2n + 1 (annoncé par /api/info.ws_port).
// --new : couveuses neuves « à configurer » (assistant d'installation), servies
// après les MASTER sur les ports suivants, comme sur leur point d'accès.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, value, index, list) => {
  if (value.startsWith('--')) acc.push([value.slice(2), list[index + 1]]);
  return acc;
}, []));
const PORT = Number(args.port || 8090);
const HOST = args.host || '127.0.0.1';
const PASSWORD = args.password || 'secret-maintenance';
// --ferme 1 : l'application passe par le Wi-Fi de la ferme (mot de passe de
// maintenance exige). Par defaut : connectee au point d'acces de la couveuse,
// sans mot de passe (comme net.cpp viaOwnAp).
const VIA_FARM = Boolean(Number(args.ferme ?? 0));
// --plateau : position de départ du plateau (gauche par défaut ; plat = aucune butée).
const TRAY = ['gauche', 'droite', 'plat'].includes(args.plateau) ? args.plateau : 'gauche';
const SIM_FIRMWARE_KEY = 'a1'.repeat(32);  // cle du firmware simule
const MASTERS = Math.max(1, Number(args.masters ?? 2));
const SLAVES = Number(args.slaves ?? 2);
const FREE = Number(args.free ?? 3);
const DUPLICATE = Number(args.duplicate ?? 1);
const NEW = Number(args.new ?? 0);
const HERE = path.dirname(fileURLToPath(import.meta.url));
// Portail de secours : même page que le firmware (chaîne brute de src/rescue_page.cpp).
const PAGE_SOURCE = path.resolve(HERE, '../../src/rescue_page.cpp');
// Numéro de la couveuse : comme le firmware (Identity::number()).
const shortNumber = (hw) => `INCUB-${hw.slice(-6)}`;
const rescuePage = () => fs.readFileSync(PAGE_SOURCE, 'utf8').split('R"portail(')[1].split(')portail"')[0];
const ALLOWED_ORIGINS = ['app://couveuse', 'http://localhost', 'https://localhost', 'capacitor://localhost', 'http://localhost:5175'];
const MAX_SLAVES = 19;
const bootAt = Date.now();

// ------------------------------------------------------------------ Radio commune
let hwCounter = 0x1b2c;
function makeModule(name, role, base) {
  hwCounter += 0x111;
  return {
    hw: `24D7EB0A${(hwCounter & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`,
    id: crypto.randomUUID(),
    name,
    role,
    masterId: null,
    online: true,
    lastSeen: Date.now(),
    identifyUntil: 0,
    live: {
      temperature: base, humidity: 55, sensor_fault: false, heating_pwm: 30, target_temperature: 37.7, target_humidity: 55,
      heater_on: true, mixing_fan_on: true, humidifier_on: false, pump_on: false, debug_led_on: false, water_level_low: false,
      water_level_empty: false, motor_running: false, motor_fault: false, temp_high_alarm: false, temp_low_alarm: false,
      turn_auto: true, phase_auto: false, motor_endstop_left: TRAY === 'gauche', motor_endstop_right: TRAY === 'droite', turn_interval_h: 3, phase: 1,
      incubation_day: 7, next_turn_s: 3600, device_time: Math.floor(Date.now() / 1000),
    },
  };
}

// Comme GatewayLink::state() du firmware.
function cloudState(node) {
  if (node.role !== 'master') return 'off';
  if (!node.wifi.connected) return 'connecting';
  return node.claimed ? 'online' : 'waiting';
}

const modules = [];
const masters = [];
const served = [];  // couveuses jointes en HTTP (MASTER et couveuses neuves)
function serveable(node, index, { wifi = '', key = 'firmware', claimed = false } = {}) {
  node.port = PORT + 2 * index;
  node.wsPort = node.port + 1;
  node.wifi = { ssid: wifi, connected: false };
  node.mesh = { key };
  node.apOn = true;
  node.ap = { always: false, heldClosed: false, ssid: '', password: '' };  // comme NVS "apcfg"
  // Ajoutée à un compte en ligne (par son numéro) ? Sinon, une fois le Wi-Fi
  // joint, elle attend qu'un compte l'ajoute (cloud.state = waiting).
  node.claimed = claimed;
  node.restartPending = false;
  node.commands = new Map();
  node.ops = new Map();
  served.push(node);
  modules.push(node);
  return node;
}
for (let m = 0; m < MASTERS; m += 1) {
  const master = makeModule(`Bâtiment ${String.fromCharCode(65 + m)}`, 'master', 37.6);
  masters.push(serveable(master, m, { wifi: m === 0 ? 'Ferme' : '', claimed: m === 0 }));
}
for (let i = 0; i < SLAVES; i += 1) {
  const slave = makeModule(`Couveuse ${i + 1}`, 'slave', 37.5 + i * 0.3);
  slave.masterId = masters[0].id;
  modules.push(slave);
}
for (let i = 0; i < FREE; i += 1) modules.push(makeModule(`Couveuse ${SLAVES + i + 1}`, 'slave', 37.4 + i * 0.2));
if (DUPLICATE && FREE > 0) {
  // Même CLOUD_INCUBATOR_ID flashé sur deux modules (cloud_secrets.h recopié).
  const copy = makeModule('Copie (même ID)', 'slave', 37.3);
  copy.id = modules[modules.length - 1].id;
  modules.push(copy);
}

for (let i = 0; i < NEW; i += 1) {
  const fresh = makeModule('', 'unconfigured', 37.2);
  fresh.name = `Couveuse ${fresh.id.slice(0, 4)}`;
  serveable(fresh, MASTERS + i, { key: 'absente' });
}

const byId = (id) => modules.filter((module) => module.id === id?.toLowerCase());
const members = (master) => modules.filter((module) => module.role === 'slave' && module.masterId === master.id);
const conflict = (module) => modules.some((other) => other !== module && other.online && other.id === module.id);

// Journal du premier MASTER : une mesure par minute, 2 h d'historique au démarrage.
const journal = [];
let seq = 0;
const journalId = 0x5eed;
for (let t = Date.now() - 2 * 3600e3; t <= Date.now(); t += 60e3) {
  seq += 1;
  journal.push({ s: seq, ...masters[0].live, temperature: +(37.7 + 0.25 * Math.sin(t / 9e5)).toFixed(2), humidity: +(55 + 3 * Math.sin(t / 7e5)).toFixed(1), device_time: Math.floor(t / 1000) });
}

function tick() {
  const now = Date.now();
  // SLAVE installé par l'assistant : son MASTER l'associe dès qu'il le voit.
  for (const node of modules) {
    if (node.role !== 'slave' || node.masterId || !node.requested || !node.online) continue;
    const master = modules.find((other) => other.role === 'master' && other.online && other.id === node.requested);
    if (master && members(master).length < MAX_SLAVES && !conflict(node)) { node.masterId = master.id; node.requested = null; }
  }
  for (const node of modules) {
    const l = node.live;
    if (!node.online) continue;
    node.lastSeen = now;
    if (l.sensor_fault) { l.temperature = null; l.humidity = null; l.device_time = Math.floor(now / 1000); continue; }
    l.temperature = +(l.target_temperature + (node.hot ? 1.6 : 0) + 0.2 * Math.sin(now / 6e4 + node.hw.charCodeAt(11)) + (Math.random() - 0.5) * 0.05).toFixed(2);
    l.humidity = +(l.target_humidity + 2 * Math.sin(now / 9e4) + (Math.random() - 0.5)).toFixed(1);
    l.heater_on = l.temperature < l.target_temperature;
    l.heating_pwm = l.heater_on ? 45 : 12;
    l.temp_high_alarm = l.temperature > l.target_temperature + 1;
    l.device_time = Math.floor(now / 1000);
    if (l.turn_auto) l.next_turn_s = Math.max(0, l.next_turn_s - 1);
  }
  if (now % 60000 < 1000) {
    seq += 1;
    journal.push({ s: seq, ...masters[0].live });
    if (journal.length > 2400) journal.shift();
  }
}
setInterval(tick, 1000);

const ageS = (module) => Math.round((Date.now() - module.lastSeen) / 1000);

function statusJson(master) {
  return {
    role: master.role, number: shortNumber(master.hw), id: master.id, name: master.name, hw: master.hw, fw: '0.6.0-sim', radio: true, channel: 6,
    journal: { count: journal.length, pending: cloudState(master) === 'online' ? 0 : 12, lost: 0 },
    live: master.live, cloud: cloudState(master) === 'online',
    nodes: members(master).map((node) => ({
      id: node.id, name: node.name, hw: node.hw, online: node.online, last_seen_s: ageS(node), pending: node.online ? 0 : 4,
      ...(node.online ? { fw: '0.6.0-sim', live: node.live } : {}),
    })),
  };
}

function modulesJson(master) {
  if (master.role !== 'master') {
    const owner = modules.find((other) => other.role === 'master' && other.id === master.masterId);
    return {
      role: master.role, self: { number: shortNumber(master.hw), id: master.id, name: master.name, fw: '0.6.0-sim' }, radio: master.role === 'slave' && master.mesh.key !== 'absente',
      key: master.mesh.key !== 'absente', assigned: Boolean(master.masterId),
      master: { id: master.masterId ?? '', name: owner?.name ?? '', reachable: Boolean(owner?.online) }, requested: master.masterId ? '' : master.requested ?? '',
    };
  }
  return {
    role: 'master', self: { number: shortNumber(master.hw), id: master.id, name: master.name, fw: '0.6.0-sim' }, radio: true, key: true, capacity: MAX_SLAVES,
    members: members(master).map((node) => ({
      id: node.id, name: node.name, online: node.online, present: node.online, last_seen_s: ageS(node), fw: '0.6.0-sim',
      conflict: conflict(node),
    })),
    detected: modules.filter((module) => module !== master && module.online && module.role !== 'unconfigured').map((module) => {
      const owner = modules.find((other) => other.role === 'master' && other.id === module.masterId);
      return {
        id: module.id, name: module.name, role: module.role, assigned: Boolean(module.masterId),
        master_id: module.masterId ?? '', master_name: owner?.name ?? '', member: module.masterId === master.id,
        members: module.role === 'master' ? members(module).length : 0, fw: '0.6.0-sim', channel: 6, age_s: ageS(module),
        conflict: conflict(module), requested: module.role === 'slave' && !module.masterId && module.requested === master.id,
      };
    }),
  };
}

// Organisation : mêmes règles que MasterCore::requestConfig (src/core/mesh_nodes.cpp).
let nextRequest = 1;
function organise(master, id, op) {
  if (!['join', 'leave', 'promote', 'identify'].includes(op)) return { error: 'Operation inconnue' };
  if (!/^[0-9a-f-]{36}$/i.test(id || '')) return { error: 'Identifiant de couveuse invalide' };
  if (id.toLowerCase() === master.id) return { error: 'Identifiant porte par plusieurs couveuses : corrigez le doublon' };
  const holders = byId(id).filter((module) => module.online && module !== master);
  const member = members(master).find((module) => module.id === id.toLowerCase());
  if (op === 'leave') {
    if (!member) return { error: "Cette couveuse n'est pas associee a ce MASTER" };
    if (!member.online) { member.masterId = null; return { done: true }; }
  } else if (!holders.length) {
    return { error: 'Couveuse non detectee sur le reseau local' };
  }
  if (holders.length > 1) return { error: 'Identifiant porte par plusieurs couveuses : corrigez le doublon' };
  const target = holders[0];
  if (target.role === 'master' && op !== 'identify') return { error: 'Cette couveuse est un MASTER : changez son role sur son interface' };
  if (op === 'join' && !member && members(master).length >= MAX_SLAVES) return { error: '19 SLAVES au maximum par MASTER' };
  const request = nextRequest++;
  const state = { request, op, state: 'pending', error: '' };
  master.ops.set(request, state);
  setTimeout(() => {
    if (!target.online) { Object.assign(state, { state: 'failed', error: 'La couveuse ne repond pas' }); return; }
    if (op === 'promote' && target.masterId && target.masterId !== master.id) {
      Object.assign(state, { state: 'failed', error: 'Couveuse associee a un autre MASTER' });
      return;
    }
    if (op === 'join') target.masterId = master.id;
    if (op === 'leave') target.masterId = null;
    if (op === 'identify') target.identifyUntil = Date.now() + 6000;
    if (op === 'promote') {
      target.masterId = null;
      setTimeout(() => { target.role = 'master'; }, 1500);  // redémarrage du module
    }
    state.state = 'succeeded';
  }, 900);
  return { request };
}

// Commandes : pending -> received -> executing -> acknowledged (ou failed).
function applyCommand(node, actuator, action) {
  const l = node.live;
  const value = Number(action);
  switch (actuator) {
    case 'temp_setpoint': if (!(value >= 30 && value <= 40)) return 'valeur hors limites'; if (l.phase_auto) return 'phases automatiques actives'; l.target_temperature = value; return null;
    case 'hum_setpoint': if (!(value >= 30 && value <= 90)) return 'valeur hors limites'; if (l.phase_auto) return 'phases automatiques actives'; l.target_humidity = value; return null;
    case 'turn_interval': if (!(value >= 1 && value <= 24)) return 'valeur hors limites'; l.turn_interval_h = value; l.next_turn_s = value * 3600; return null;
    case 'turn_auto': l.turn_auto = action === 'on'; return null;
    case 'phase_auto': l.phase_auto = action === 'on'; return null;
    case 'mixing_fan': l.mixing_fan_on = action !== 'off'; return null;
    case 'pump': l.pump_on = action === 'on'; return null;
    case 'debug_led': l.debug_led_on = action === 'on'; return null;
    case 'turning_motor':
      // Comme le vrai plateau : la butée de départ se relâche pendant la bascule,
      // celle d'arrivée s'appuie à la fin.
      {
        const toLeft = !l.motor_endstop_left;
        l.motor_running = true;
        l.motor_endstop_left = false;
        l.motor_endstop_right = false;
        setTimeout(() => { l.motor_running = false; l.motor_endstop_left = toLeft; l.motor_endstop_right = !toLeft; l.next_turn_s = l.turn_interval_h * 3600; }, 4000);
      }
      return null;
    default: return 'commande inconnue';
  }
}
function localCommand(master, target, actuator, action) {
  let node = master;
  if (target && target.toLowerCase() !== master.id) {
    // Identifiant de couveuse (ou adresse interne pour les anciens clients).
    node = members(master).find((module) => module.id === target.toLowerCase() || module.hw === target.toUpperCase());
  }
  if (!node) return { error: 'Couveuse non associee a ce MASTER' };
  if (!['temp_setpoint', 'hum_setpoint', 'turn_interval', 'turn_auto', 'phase_auto', 'mixing_fan', 'turning_motor', 'pump', 'debug_led'].includes(actuator)) return { error: 'commande inconnue' };
  const id = crypto.randomUUID();
  const command = { status: 'pending', detail: '' };
  master.commands.set(id, command);
  if (!node.online) return { id };  // reste en attente : le SLAVE est injoignable
  setTimeout(() => { command.status = 'received'; }, 600);
  setTimeout(() => { command.status = 'executing'; }, 1200);
  setTimeout(() => {
    const error = applyCommand(node, actuator, action);
    command.status = error ? 'failed' : 'acknowledged';
    command.detail = error || '';
  }, actuator === 'turning_motor' ? 5000 : 2000);
  return { id };
}

function info(master) {
  return {
    role: master.role, number: shortNumber(master.hw), id: master.id, name: master.name, id_source: 'genere', restart_pending: master.restartPending,
    fw: '0.6.0-sim', ws_port: master.wsPort, sdk: 'simulateur', chip: 'ESP32 (simulé)', uptime_s: Math.round((Date.now() - bootAt) / 1000),
    reset_reason: 'mise sous tension', heap_free: 182000, heap_min: 151000, sketch_size: 1655703, sketch_free: 1966080,
    wifi: {
      configured: (master.role !== 'slave' || Boolean(master.wifi.try)) && Boolean(master.wifi.ssid), ssid: master.wifi.ssid,
      connected: master.wifi.connected, ip: master.wifi.connected ? HOST : '', rssi: master.wifi.connected ? -61 : 0, try: master.wifi.try || 'idle',
    },
    ap: {
      on: master.apOn, rescue: master.apOn && !master.ap.always && !master.wifi.connected, always: master.ap.always,
      held_closed: master.ap.heldClosed, custom: Boolean(master.ap.ssid || master.ap.password),
      ssid: master.ap.ssid || `Couveuse-${master.hw.slice(-4)}`, ip: master.apOn ? '192.168.4.1' : '', clients: master.apOn ? 1 : 0,
    },
    mesh: { radio: master.role !== 'unconfigured' && master.mesh.key !== 'absente', channel: 6, key: master.mesh.key, fingerprint: master.mesh.key === 'absente' ? '' : (master.mesh.fingerprint || 'A1B2C3D4') },
    cloud: { state: cloudState(master), online: cloudState(master) === 'online' },
    maintenance: { default_password: false, http_ota: true, arduino_ota: false, direct: master.role === 'unconfigured' || !VIA_FARM },
  };
}

// Redémarrage simulé : identifiant et rôle en attente appliqués.
function reboot(node, change = {}) {
  if (node.pendingId) node.id = node.pendingId;
  node.pendingId = null;
  node.restartPending = false;
  if (change.role && change.role !== node.role) {
    if (node.role === 'master') members(node).forEach((slave) => { slave.masterId = null; });
    node.role = change.role;
    node.masterId = null;
    if (node.role === 'master' && !masters.includes(node)) masters.push(node);
  }
  if (change.role === 'slave') { node.masterId = null; node.requested = change.requested; }
  if (node.role === 'master' && node.wifi.ssid) setTimeout(() => { node.wifi.connected = true; }, 3000);
}

// ------------------------------------------------------------------ HTTP
const sameOrigin = (req, origin) => origin === `http://${req.headers.host}`;
function send(res, req, code, body, { corsOk = true } = {}) {
  const origin = req.headers.origin;
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  if (corsOk && origin && ALLOWED_ORIGINS.includes(origin)) Object.assign(headers, { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' });
  res.writeHead(code, headers);
  res.end(JSON.stringify(body));
}
const expectedAuth = `Basic ${Buffer.from(`admin:${PASSWORD}`).toString('base64')}`;
// Portail : même origine uniquement.
function authorized(req, res) {
  const origin = req.headers.origin;
  if (origin && !sameOrigin(req, origin)) { send(res, req, 403, { error: 'origine refusee' }, { corsOk: false }); return false; }
  if (req.headers.authorization !== expectedAuth) { send(res, req, 401, { error: 'mot de passe de maintenance requis' }, { corsOk: false }); return false; }
  return true;
}
// Organisation : portail ou plateforme OFFLINE (origines de l'application).
// fresh : couveuse neuve ; par son point d'acces : sans mot de passe (comme net.cpp authorizedApp).
function authorizedApp(req, res, fresh = false) {
  const origin = req.headers.origin;
  if (origin && !sameOrigin(req, origin) && !ALLOWED_ORIGINS.includes(origin)) { send(res, req, 403, { error: 'origine refusee' }, { corsOk: false }); return false; }
  if (fresh || !VIA_FARM) return true;
  if (req.headers.authorization !== expectedAuth) { send(res, req, 401, { error: 'mot de passe de maintenance requis' }); return false; }
  return true;
}
const readBody = (req) => new Promise((resolve) => { const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => resolve(Buffer.concat(chunks))); });

function handler(master) {
  return async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const origin = req.headers.origin;
    if (req.method === 'OPTIONS') {
      const headers = {};
      if (origin && ALLOWED_ORIGINS.includes(origin)) {
        Object.assign(headers, {
          'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type, Authorization',
          'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Max-Age': '600', Vary: 'Origin',
        });
      }
      res.writeHead(204, headers);
      res.end();
      return undefined;
    }
    const route = `${req.method} ${url.pathname}`;
    if (route === 'GET /') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(rescuePage());
      return undefined;
    }
    if (route === 'GET /api/state') return send(res, req, 200, statusJson(master));
    if (route === 'GET /api/info') return send(res, req, 200, info(master));
    if (route === 'GET /api/modules') return send(res, req, 200, modulesJson(master));
    if (route === 'GET /api/modules/op') {
      const op = master.ops.get(Number(url.searchParams.get('request')));
      return op ? send(res, req, 200, op) : send(res, req, 404, { error: 'operation inconnue' });
    }
    if (route === 'GET /api/journal') {
      const after = Number(url.searchParams.get('after') || 0);
      const limit = Math.min(60, Number(url.searchParams.get('limit') || 60));
      const records = journal.filter((r) => r.s > after).slice(0, limit);
      return send(res, req, 200, { journal_id: journalId, oldest: journal[0]?.s ?? 1, head: seq, period_s: 60, records, next: records.at(-1)?.s ?? after });
    }
    if (route === 'POST /api/command') {
      if (origin && !sameOrigin(req, origin) && !ALLOWED_ORIGINS.includes(origin)) return send(res, req, 403, { error: 'origine refusee' });
      const body = new URLSearchParams((await readBody(req)).toString());
      const result = localCommand(master, body.get('target') || '', body.get('actuator') || '', body.get('action') || '');
      return send(res, req, result.error ? 400 : 202, result);
    }
    if (route === 'GET /api/command') {
      const command = master.commands.get(url.searchParams.get('id'));
      return command ? send(res, req, 200, command) : send(res, req, 404, { error: 'commande inconnue' });
    }
    if (route === 'GET /api/wifi/scan') {  // toutes les couveuses (passage en ligne)
      return send(res, req, 200, { scanning: false, networks: [{ ssid: 'Ferme', rssi: -58, channel: 6, open: false }, { ssid: 'Voisin', rssi: -80, channel: 11, open: false }] });
    }
    if (route === 'GET /api/mesh') {  // cle de l'installation : point d'acces ou mot de passe
      if (!authorizedApp(req, res)) return undefined;
      const hex = master.mesh.hex || (master.mesh.key === 'firmware' ? SIM_FIRMWARE_KEY : '');
      return hex ? send(res, req, 200, { key: hex }) : send(res, req, 404, { error: "aucune cle d'installation" });
    }
    const appRoutes = {
      'POST /api/modules': true, 'POST /api/identity': true, 'POST /api/role': true, 'POST /api/mesh': true, 'POST /api/reboot': true,
      'POST /api/wifi': true, 'POST /api/ap': true, 'POST /api/factory-reset': true, 'POST /api/online': true,
    };
    if (appRoutes[route]) {
      if (!authorizedApp(req, res, master.role === 'unconfigured')) return undefined;
      const body = new URLSearchParams((await readBody(req)).toString());
      if (route === 'POST /api/online') {  // comme net.cpp handleOnline : rôle changé seulement si le Wi-Fi répond
        const ssid = (body.get('ssid') || '').trim();
        const password = body.get('password') || '';
        if (!ssid || ssid.length > 32 || (password && password.length < 8)) return send(res, req, 400, { error: 'nom du Wi-Fi ou mot de passe invalide (8 caracteres minimum)' });
        const becomesMaster = master.role !== 'master';
        master.wifi = { ssid, connected: false, try: 'trying' };
        setTimeout(() => {
          if (password === 'mauvais-mdp') { master.wifi.try = 'failed'; return; }  // mot de passe refusé par la box
          Object.assign(master.wifi, { connected: true, try: 'ok' });
          if (!becomesMaster) return;
          setTimeout(() => {
            if (master.mesh.key === 'absente') master.mesh = { key: 'portail', hex: crypto.randomBytes(32).toString('hex'), fingerprint: 'C0FFEE42' };
            reboot(master, { role: 'master' });
            master.wifi = { ssid, connected: false };
          }, 5000);
        }, 3000);
        return send(res, req, 200, { ok: true, becomes_master: becomesMaster });
      }
      if (route === 'POST /api/wifi') {
        if (master.role === 'slave') return send(res, req, 409, { error: "un SLAVE n'utilise pas le Wi-Fi" });
        const ssid = body.get('ssid') || '';
        const password = body.get('password') || '';
        if (!ssid || ssid.length > 32 || (password && password.length < 8)) return send(res, req, 400, { error: 'nom de reseau ou mot de passe invalide (8 caracteres minimum)' });
        master.wifi = { ssid, connected: false };
        if (master.role === 'master') setTimeout(() => { master.wifi.connected = true; }, 3000);
        return send(res, req, 200, { ok: true });
      }
      if (route === 'POST /api/modules') {
        if (master.role !== 'master') return send(res, req, 409, { error: 'Seul un MASTER organise les couveuses' });
        const result = organise(master, body.get('id'), body.get('op'));
        if (result.error) return send(res, req, 409, result);
        return send(res, req, result.request ? 202 : 200, result);
      }
      if (route === 'POST /api/identity') {
        if (body.has('name')) {
          const name = body.get('name').trim();
          if (name.length < 2 || Buffer.byteLength(name) > 24 || /["\\]/.test(name)) return send(res, req, 400, { error: 'nom invalide (2 a 24 caracteres, sans guillemet)' });
          master.name = name;
        }
        if (body.has('id') && body.get('id') !== master.id) {
          if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.get('id'))) return send(res, req, 400, { error: 'CLOUD_INCUBATOR_ID invalide (UUID)' });
          master.pendingId = body.get('id').toLowerCase();
          master.restartPending = true;
        } else if (body.get('regenerate') === '1') {
          master.pendingId = crypto.randomUUID();
          master.restartPending = true;
        }
        return send(res, req, 200, { ok: true, restart_required: master.restartPending });
      }
      if (route === 'POST /api/role') {
        const role = body.get('role');
        if (role !== 'master' && role !== 'slave') return send(res, req, 400, { error: 'role attendu : master ou slave' });
        const wanted = (body.get('master') || '').trim().toLowerCase();
        if (role === 'slave' && wanted && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(wanted)) return send(res, req, 400, { error: 'identifiant du MASTER invalide' });
        if (wanted && wanted === master.id) return send(res, req, 400, { error: 'une couveuse ne peut pas etre son propre MASTER' });
        const same = master.role === role && (!wanted || master.masterId === wanted);
        if (same) return send(res, req, 200, { ok: true, restarting: false });
        // Comme le firmware : rôle mémorisé, ancienne organisation effacée, redémarrage.
        master.restartPending = true;
        setTimeout(() => reboot(master, { role, requested: role === 'slave' ? wanted || null : null }), 1500);
        return send(res, req, 200, { ok: true, restarting: true });
      }
      if (route === 'POST /api/mesh') {
        const key = (body.get('key') || '').trim();
        if (key && !/^[0-9a-fA-F]{64}$/.test(key)) return send(res, req, 400, { error: 'cle invalide (64 caracteres hexadecimaux, non nulle)' });
        master.mesh = { key: key ? 'portail' : 'firmware', hex: key.toLowerCase(), fingerprint: key ? crypto.createHash('sha256').update(Buffer.from(key, 'hex')).digest('hex').slice(0, 8).toUpperCase() : '' };
        return send(res, req, 200, { ok: true, restart_required: true });
      }
      if (route === 'POST /api/reboot') {
        setTimeout(() => reboot(master), 800);
        return send(res, req, 200, { ok: true });
      }
      if (route === 'POST /api/factory-reset') {  // comme net.cpp factoryWipe : numéro (et compte en ligne) conservés
        if (body.get('confirm') !== '1') return send(res, req, 400, { error: 'confirmation attendue (confirm=1)' });
        setTimeout(() => {
          if (master.role === 'master') members(master).forEach((slave) => { slave.masterId = null; });
          const index = masters.indexOf(master);
          if (index >= 0) masters.splice(index, 1);
          Object.assign(master, {
            role: 'unconfigured', name: `Couveuse ${master.id.slice(0, 4)}`, masterId: null, requested: null,
            wifi: { ssid: '', connected: false }, mesh: { key: 'absente' },
            apOn: true, ap: { always: false, heldClosed: false, ssid: '', password: '' }, restartPending: false, pendingId: null,
          });
        }, 800);
        return send(res, req, 200, { ok: true, restarting: true });
      }
      if (route === 'POST /api/ap') {  // comme net.cpp handleApSave
        const printable = (v) => /^[\x20-\x7e]*$/.test(v);
        const ssid = (body.get('ssid') || '').trim();
        const password = body.get('password') || '';
        if (ssid && (ssid.length > 32 || !printable(ssid))) return send(res, req, 400, { error: "nom du point d'acces : 1 a 32 caracteres (lettres, chiffres, ponctuation)" });
        if (password && (password.length < 8 || password.length > 63 || !printable(password))) return send(res, req, 400, { error: "mot de passe du point d'acces : 8 a 63 caracteres" });
        const changed = body.get('reset') === '1' || Boolean(ssid) || Boolean(password);
        if (body.get('reset') === '1') Object.assign(master.ap, { ssid: '', password: '' });
        if (ssid) master.ap.ssid = ssid;
        if (password) master.ap.password = password;
        if (body.has('on')) {
          const on = body.get('on') === '1';
          master.apOn = on;
          master.ap.always = on;
          master.ap.heldClosed = !on;
        }
        return send(res, req, 200, changed ? { ok: true, reconnect: true } : { ok: true });
      }
    }
    const maintenance = { 'POST /api/ota': true };
    if (maintenance[route]) {
      if (!authorized(req, res)) return undefined;
      const raw = await readBody(req);
      if (route === 'POST /api/ota') {
        // Comme Update.end() : refuse ce qui n'est pas une image ESP32 (octet magique 0xE9).
        const start = raw.indexOf(Buffer.from('\r\n\r\n')) + 4;
        if (raw[start] !== 0xe9) return send(res, req, 400, { error: 'mise a jour refusee : Wrong Magic Byte' });
        return send(res, req, 200, { ok: true, restarting: true });
      }
      return send(res, req, 200, { ok: true });
    }
    return send(res, req, 404, { error: 'introuvable' });
  };
}

// ------------------------------------------------------------------ WebSocket (RFC 6455, texte uniquement)
function frame(text) {
  const payload = Buffer.from(text);
  const len = payload.length;
  let header;
  if (len < 126) header = Buffer.from([0x81, len]);
  else if (len < 65536) header = Buffer.from([0x81, 126, len >> 8, len & 0xff]);
  else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

for (const master of served) {
  http.createServer(handler(master)).listen(master.port, HOST);
  const sockets = new Set();
  const wsServer = http.createServer((req, res) => { res.writeHead(426); res.end(); });
  wsServer.on('upgrade', (req, socket) => {
    const accept = crypto.createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sockets.add(socket);
    socket.on('data', (data) => { if ((data[0] & 0x0f) === 0x8) socket.end(); });
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => sockets.delete(socket));
  });
  setInterval(() => {
    const data = frame(JSON.stringify(statusJson(master)));
    for (const socket of sockets) socket.write(data);
  }, 2000);
  wsServer.listen(master.wsPort, HOST);
  console.log(`${master.role === 'master' ? 'MASTER' : 'Couveuse neuve'} « ${master.name} » ${master.id} : http://${HOST}:${master.port} (WebSocket ${master.wsPort})`);
}
console.log(VIA_FARM ? `Wi-Fi de la ferme : mot de passe de maintenance « ${PASSWORD} »` : 'Point d’accès de la couveuse : aucun mot de passe de maintenance');
console.log(`${modules.length} couveuses sur la radio`);

// Commandes de pilotage du simulateur (scénarios de test) sur l'entrée standard.
//   off <nom|index> · on <nom|index> · hot · fault · list
process.stdin.on('data', (chunk) => {
  const [cmd, ...rest] = chunk.toString().trim().split(/\s+/);
  const arg = rest.join(' ');
  const find = () => modules.find((module, index) => String(index) === arg || module.name === arg);
  if (cmd === 'off' || cmd === 'slave-off') { const node = cmd === 'slave-off' ? members(masters[0])[Number(arg || 0)] : find(); if (node) node.online = false; }
  if (cmd === 'on' || cmd === 'slave-on') { const node = cmd === 'slave-on' ? members(masters[0])[Number(arg || 0)] : find(); if (node) node.online = true; }
  if (cmd === 'hot') masters[0].hot = !masters[0].hot;
  if (cmd === 'fault') masters[0].live.sensor_fault = !masters[0].live.sensor_fault;
  if (cmd === 'list') {
    modules.forEach((module, index) => console.log(index, module.role, module.name, module.id, module.online ? 'en ligne' : 'hors ligne',
      module.masterId ? `-> ${modules.find((m) => m.id === module.masterId)?.name}` : ''));
  }
  console.log('ok', cmd);
});
