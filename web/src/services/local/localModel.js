// Logique de la plateforme OFFLINE, indépendante de React (testée dans localModel.test.js).
import { couveuseNumber } from '../../lib/format';

const MINUTE = 60000;
const VALID_EPOCH = 1577836800; // 2020-01-01 : en dessous, l'horloge du module n'est pas réglée

// Conditions d'alerte lues dans les mesures du module (mêmes gravités que le Cloud).
export const ALERT_RULES = [
  { type: 'sensor_fault', severity: 'critique', message: 'Sonde de température / humidité en défaut', test: (l) => l.sensor_fault === true },
  { type: 'temp_high', severity: 'critique', message: 'Température trop élevée', test: (l) => l.temp_high_alarm === true },
  { type: 'temp_low', severity: 'élevée', message: 'Température trop basse', test: (l) => l.temp_low_alarm === true },
  { type: 'water_empty', severity: 'critique', message: 'Réservoir d’eau vide', test: (l) => l.water_level_empty === true },
  { type: 'water_low', severity: 'moyenne', message: 'Niveau d’eau bas', test: (l) => l.water_level_low === true && l.water_level_empty !== true },
  { type: 'motor_fault', severity: 'élevée', message: 'Défaut du moteur de retournement', test: (l) => l.motor_fault === true },
];

// Écart entre l'horloge de cet appareil et celle du module (ms). Nul si le module
// est à l'heure (± 2 min) ; si son horloge n'est pas réglée, les dates du journal
// sont recalées sur l'heure de cet appareil.
export function clockOffset(live, now = Date.now()) {
  const deviceTime = Number(live?.device_time);
  if (!Number.isFinite(deviceTime) || deviceTime <= 0) return null;
  const offset = now - deviceTime * 1000;
  return Math.abs(offset) <= 2 * MINUTE && deviceTime >= VALID_EPOCH ? 0 : offset;
}

const minute = (t) => Math.floor(t / MINUTE) * MINUTE;

export function readingRecord(uid, live, t, source) {
  if (!live) return null;
  return {
    uid,
    t: minute(t),
    source,
    temperature: live.sensor_fault ? null : live.temperature ?? null,
    humidity: live.sensor_fault ? null : live.humidity ?? null,
    target_temperature: live.target_temperature ?? null,
    target_humidity: live.target_humidity ?? null,
    heating_pwm: live.heating_pwm ?? null,
    heater_on: live.heater_on ?? null,
    sensor_fault: Boolean(live.sensor_fault),
  };
}

export function journalRecords(uid, records, offsetMs) {
  if (offsetMs === null || offsetMs === undefined) return [];
  return records
    .filter((record) => Number(record.device_time) > 0)
    .map((record) => readingRecord(uid, record, record.device_time * 1000 + offsetMs, 'journal'));
}

// Identifiant logique d'une couveuse : CLOUD_INCUBATOR_ID annoncé par le module
// (adresse interne seulement pour un ancien firmware qui ne l'annonce pas).
export const moduleUid = (node) => (node?.id ? String(node.id).toLowerCase() : node?.hw ?? null);

function defaultName(module) {
  if (module.name) return module.name;
  return module.role === 'master' ? 'Couveuse MASTER' : `Couveuse ${String(module.uid).slice(0, 4)}`;
}

// Couveuses jointes par le MASTER, au format des cartes de couveuse.
export function modulesFromState(status, { names = {}, reachable = true, receivedAt = Date.now() } = {}) {
  const ownUid = moduleUid(status);
  if (!ownUid) return [];
  const own = {
    uid: ownUid, hw: status.hw ?? null, name: status.name ?? null, role: status.role, fw: status.fw, online: true, live: status.live, lastSeenS: 0,
    masterUid: status.role === 'slave' ? status.master_id || null : null,
  };
  const others = (status.nodes || []).map((node) => ({
    uid: moduleUid(node), hw: node.hw ?? null, name: node.name ?? null, role: 'slave', fw: node.fw ?? null, online: Boolean(node.online),
    live: node.live ?? null, lastSeenS: node.last_seen_s ?? null, pending: node.pending ?? 0, masterUid: ownUid,
  }));
  return [own, ...others].map((module) => ({
    ...module,
    id: module.uid,
    number: couveuseNumber(module.hw),
    nom: names[module.uid] || defaultName(module),
    device_role: module.role,
    link: !reachable ? 'local_unreachable' : module.online ? 'local_ok' : 'module_offline',
    latest: module.live ? { ...module.live, recorded_at: new Date(receivedAt - (module.lastSeenS || 0) * 1000).toISOString() } : null,
    cycle: module.live?.incubation_day > 0 ? { current_day: module.live.incubation_day, species: null } : null,
  }));
}

// Conditions d'alerte actives pour chaque module joignable.
export function activeConditions(modules) {
  const result = [];
  modules.forEach((module) => {
    if (module.link === 'module_offline') {
      result.push({ uid: module.uid, type: 'offline', severity: 'moyenne', message: 'Couveuse injoignable par le MASTER' });
      return;
    }
    if (module.link !== 'local_ok' || !module.live) return;
    ALERT_RULES.forEach((rule) => {
      if (rule.test(module.live)) result.push({ uid: module.uid, type: rule.type, severity: rule.severity, message: rule.message });
    });
  });
  return result;
}

// Ouvre les nouvelles alertes et clôt celles dont la condition a disparu.
// Si le MASTER est injoignable, rien n'est clos : l'état réel est inconnu.
export function reconcileAlerts(existing, conditions, { now = Date.now(), reachable = true } = {}) {
  const open = existing.filter((alert) => !alert.endedAt);
  const changes = [];
  conditions.forEach((condition) => {
    if (!open.some((alert) => alert.uid === condition.uid && alert.type === condition.type)) {
      changes.push({ ...condition, id: `${condition.uid}:${condition.type}:${now}`, startedAt: now, endedAt: null, seen: false });
    }
  });
  if (reachable) {
    open.forEach((alert) => {
      if (!conditions.some((condition) => condition.uid === alert.uid && condition.type === alert.type)) {
        changes.push({ ...alert, endedAt: now });
      }
    });
  }
  return changes;
}

// Couveuses déjà vues, affichées avec leur dernier état connu quand le MASTER ne répond pas.
export function modulesFromKnown(known, link, masterUid = null) {
  return known
    .filter((module) => !masterUid || module.uid === masterUid || module.masterUid === masterUid)
    .map((module) => ({
      uid: module.uid, hw: module.hw ?? null, role: module.role, fw: module.fw, online: false, live: module.lastLive ?? null, masterUid: module.masterUid ?? null,
      id: module.uid,
      number: couveuseNumber(module.hw),
      nom: module.alias || defaultName(module),
      device_role: module.role,
      link,
      latest: module.lastLive ? { ...module.lastLive, recorded_at: new Date(module.lastSeen).toISOString() } : null,
      cycle: module.lastLive?.incubation_day > 0 ? { current_day: module.lastLive.incubation_day, species: null } : null,
    }))
    .sort((a, b) => (a.role === 'master' ? -1 : b.role === 'master' ? 1 : a.nom.localeCompare(b.nom)));
}

// Opérations d'organisation locale (MASTER/SLAVE) proposées pour une couveuse
// détectée ou associée. Les règles finales sont appliquées par le MASTER.
export function organiseActions(entry, { isMember }) {
  if (entry.conflict) return [];
  if (entry.role === 'master') return ['identify'];
  if (isMember) return ['identify', 'promote', 'leave'];
  return ['join', 'identify', ...(entry.assigned ? [] : ['promote'])];
}
