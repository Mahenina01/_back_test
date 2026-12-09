// Client de l'API locale des modules ESP32 (firmware/src/net.cpp) : liaison directe sur le
// réseau local, sans Internet ni serveur. Seules des adresses locales sont acceptées.
export const DEFAULT_HOST = '192.168.4.1';
const TIMEOUT_MS = 5000;
const FINAL = ['acknowledged', 'failed'];

// Adresses privées (RFC 1918), boucle locale, lien local et noms mDNS « .local ».
const PRIVATE_HOST = /^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|127\.\d+\.\d+\.\d+|localhost|[a-z0-9-]+\.local)$/i;

export function parseHost(input) {
  const raw = String(input || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  const match = raw.match(/^([^:]+)(?::(\d{1,5}))?$/);
  if (!match) return null;
  const [, host, port] = match;
  if (!PRIVATE_HOST.test(host)) return null;
  if (port && (Number(port) < 1 || Number(port) > 65535)) return null;
  return port ? `${host}:${port}` : host;
}

export function isLocalHost(input) {
  return parseHost(input) !== null;
}

// Identifiant de couveuse (CLOUD_INCUBATOR_ID) : UUID.
export const INCUBATOR_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// En-tête explicite (jamais de dialogue navigateur) : le mot de passe de
// maintenance reste en mémoire de la session, il n'est pas enregistré.
function basicAuth(password) {
  const bytes = new TextEncoder().encode(`admin:${password}`);
  return `Basic ${btoa(String.fromCharCode(...bytes))}`;
}

async function request(host, path, {
  method = 'GET', body, timeout = TIMEOUT_MS, password,
} = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(`http://${host}${path}`, {
      method,
      body: body ? new URLSearchParams(body) : undefined,
      headers: password ? { Authorization: basicAuth(password) } : undefined,
      signal: controller.signal,
      cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = response.status === 401 ? 'Mot de passe de maintenance incorrect.' : data.error;
      const error = new Error(message || `La couveuse a répondu ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return data;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('La couveuse ne répond pas (délai dépassé).');
    if (error instanceof TypeError) throw new Error('Couveuse injoignable sur le réseau local.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

// Recherche d'un MASTER sans adresse à saisir (l'utilisateur ne voit jamais
// d'adresse) : d'abord les adresses déjà connues (Wi-Fi du MASTER, dernière
// adresse sur le Wi-Fi de la ferme), puis tout le réseau de la ferme (mêmes
// trois premiers nombres que la dernière adresse connue). uid : MASTER attendu
// sur le réseau de la ferme ; sur une adresse connue, tout MASTER convient.
export async function findMaster({ hosts = [], uid = null, subnets = [], timeout = 1500 } = {}) {
  const probe = async (host, strict) => {
    try {
      const info = await request(host, '/api/info', { timeout });
      if (info.role !== 'master') return null;
      if (strict && uid && String(info.id).toLowerCase() !== uid) return null;
      return { host, info };
    } catch {
      return null;
    }
  };
  const known = [...new Set(hosts.map(parseHost).filter(Boolean))];
  for (const host of known) {
    const found = await probe(host, false);
    if (found) return found;
  }
  const prefixes = [...new Set(subnets.map((ip) => String(ip || '').split('.').slice(0, 3).join('.'))
    .filter((prefix) => parseHost(`${prefix}.1`)))];
  for (const prefix of prefixes) {
    for (let start = 1; start < 255; start += 32) {
      const batch = [];
      for (let n = start; n < Math.min(start + 32, 255); n += 1) batch.push(probe(`${prefix}.${n}`, true));
      const found = (await Promise.all(batch)).find(Boolean);
      if (found) return found;
    }
  }
  return null;
}

export function createEspClient(hostInput) {
  const host = parseHost(hostInput);
  if (!host) throw new Error('Adresse invalide : utilisez une adresse du réseau local (ex. 192.168.4.1).');
  const hostname = host.split(':')[0];

  return {
    host,
    portalUrl: `http://${host}/`,
    getInfo: () => request(host, '/api/info'),
    getState: () => request(host, '/api/state'),
    getJournal: (after = 0, limit = 60) => request(host, `/api/journal?after=${after}&limit=${limit}`),
    sendCommand: (target, actuator, action) => request(host, '/api/command', { method: 'POST', body: { target: target || '', actuator, action } }),
    getCommand: (id) => request(host, `/api/command?id=${encodeURIComponent(id)}`),

    // Organisation locale MASTER/SLAVE. password : seulement par le Wi-Fi de la
    // ferme ; par le point d'accès de la couveuse, aucun n'est demandé.
    getModules: () => request(host, '/api/modules'),
    organise: (id, op, password) => request(host, '/api/modules', { method: 'POST', body: { id, op }, password }),
    getOrganise: (requestId) => request(host, `/api/modules/op?request=${encodeURIComponent(requestId)}`),
    setIdentity: (fields, password) => request(host, '/api/identity', { method: 'POST', body: fields, password }),
    // master : CLOUD_INCUBATOR_ID du MASTER choisi pour un SLAVE (assistant d'installation).
    setRole: (role, password, master) => request(host, '/api/role', {
      method: 'POST', body: master ? { role, master } : { role }, password,
    }),
    setWifi: (ssid, wifiPassword, password) => request(host, '/api/wifi', {
      method: 'POST', body: { ssid, password: wifiPassword }, password,
    }),
    scanWifi: () => request(host, '/api/wifi/scan', { timeout: 8000 }),
    // Réseaux Wi-Fi vus par la couveuse, un par nom, du plus fort au plus faible.
    async scanNetworks() {
      for (let i = 0; i < 12; i += 1) {
        const result = await this.scanWifi();
        if (!result.scanning) {
          const unique = new Map((result.networks || []).filter((n) => n.ssid).map((n) => [n.ssid, n]));
          return [...unique.values()].sort((a, b) => b.rssi - a.rssi);
        }
        await new Promise((resolve) => { setTimeout(resolve, 1500); });
      }
      return [];
    },
    // Passage en ligne, quel que soit le rôle (net.cpp handleOnline) : la couveuse
    // essaie le Wi-Fi ; si elle n'est pas MASTER, elle le devient une fois le Wi-Fi
    // joint et redémarre. Suivi : getInfo().wifi.try (trying | ok | failed).
    goOnline: ({ ssid, password: wifiPassword }, password) => request(host, '/api/online', {
      method: 'POST', body: { ssid, password: wifiPassword }, password,
    }),
    // Point d'accès : { on: '1'|'0' } ouvre / ferme, { ssid, password } renomme,
    // { reset: '1' } revient au nom et au mot de passe du firmware.
    setAp: (fields, password) => request(host, '/api/ap', { method: 'POST', body: fields, password }),
    setMeshKey: (key, password) => request(host, '/api/mesh', { method: 'POST', body: { key }, password }),
    // Clé de l'installation lue sur le MASTER (assistant) : sans mot de passe par
    // son point d'accès, avec le mot de passe par le Wi-Fi de la ferme.
    getMeshKey: (password) => request(host, '/api/mesh', { password }),
    reboot: (password) => request(host, '/api/reboot', { method: 'POST', body: {}, password }),
    // Remise à l'état d'usine : la couveuse efface ses réglages et redémarre neuve.
    factoryReset: (password) => request(host, '/api/factory-reset', { method: 'POST', body: { confirm: '1' }, password }),

    // Suit une opération d'organisation jusqu'à la réponse de la couveuse visée.
    async waitForOrganise(requestId, { timeoutMs = 20000, intervalMs = 700 } = {}) {
      const started = Date.now();
      while (Date.now() - started < timeoutMs) {
        const current = await this.getOrganise(requestId).catch(() => null);
        if (current?.state === 'succeeded') return current;
        if (current?.state === 'failed') throw new Error(current.error || 'Refusée par la couveuse.');
        await new Promise((resolve) => { setTimeout(resolve, intervalMs); });
      }
      throw new Error('Pas de réponse de la couveuse : vérifiez qu’elle est allumée et à portée.');
    },

    // Suit une commande jusqu'à la confirmation du module. Sans réponse finale dans
    // le délai, l'état est « inconnu » : jamais présenté comme exécuté.
    async waitForCommand(id, { onProgress, timeoutMs = 60000, intervalMs = 800 } = {}) {
      const started = Date.now();
      let last = null;
      while (Date.now() - started < timeoutMs) {
        const current = await this.getCommand(id).catch(() => null);
        if (current) {
          if (current.status !== last?.status) onProgress?.(current);
          last = current;
          if (current.status === 'acknowledged') return current;
          if (current.status === 'failed') throw new Error(current.detail || 'Refusée par la couveuse.');
        }
        await new Promise((resolve) => { setTimeout(resolve, intervalMs); });
      }
      throw new Error('Aucune confirmation de la couveuse : état inconnu, vérifiez-la.');
    },

    // État en temps réel : WebSocket du module, avec relève HTTP si elle tombe.
    subscribe({ wsPort = 81, onState, onError }) {
      let socket = null;
      let pollTimer = null;
      let retryTimer = null;
      let closed = false;
      const poll = () => {
        clearTimeout(pollTimer);
        pollTimer = setTimeout(async () => {
          if (closed) return;
          try { onState(await request(host, '/api/state')); } catch (error) { onError?.(error); }
          if (!socket || socket.readyState !== 1) poll();
        }, 3000);
      };
      const open = () => {
        if (closed) return;
        try {
          socket = new WebSocket(`ws://${hostname}:${wsPort}/`);
        } catch {
          poll();
          return;
        }
        // Relève HTTP dès maintenant : un flux qui reste « en connexion » (adresse
        // muette sur le Wi-Fi de la ferme) ne doit pas faire croire la couveuse
        // injoignable. La relève s'arrête d'elle-même une fois le flux ouvert.
        poll();
        socket.onmessage = (event) => {
          try { onState(JSON.parse(event.data)); } catch { /* trame incomplète ignorée */ }
        };
        socket.onclose = () => {
          if (closed) return;
          poll();
          retryTimer = setTimeout(open, 5000);
        };
      };
      open();
      return () => {
        closed = true;
        clearTimeout(pollTimer);
        clearTimeout(retryTimer);
        if (socket) { socket.onclose = null; socket.close(); }
      };
    },
  };
}

export const ACTIONS_FINAL = FINAL;
