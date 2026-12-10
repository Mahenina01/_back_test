import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';

import { notify } from '../../components/ui/toast';
import { platform } from '../../platform';
import { localDb } from '../storage/localDb';
import {
  createEspClient, DEFAULT_HOST, findMaster, parseHost,
} from './espClient';
import {
  activeConditions, clockOffset, journalRecords, moduleUid, modulesFromKnown, modulesFromState, readingRecord, reconcileAlerts,
} from './localModel';

const LocalContext = createContext(null);
const STALE_MS = 10000;
const JOURNAL_EVERY_MS = 10 * 60000;

// MASTER enregistrés sur cet appareil : [{ uid, host, lan, name }]. Un MASTER
// est désigné par son identifiant ; ses adresses (host : utilisée ; lan : sur
// le Wi-Fi de la ferme) ne sont jamais affichées et sont retrouvées seules.
const upsertMaster = (list, entry) => {
  const others = list.filter((item) => item.uid !== entry.uid && !(item.uid === null && item.host === entry.host));
  return [...others, entry];
};

// Liaison directe avec les MASTER du réseau local + stockage IndexedDB.
export function LocalProvider({ children }) {
  const [masters, setMasters] = useState([]);
  const [activeUid, setActiveUid] = useState(null);
  const [host, setHostState] = useState(null);
  const [status, setStatus] = useState(null);
  const [info, setInfo] = useState(null);
  const [lastOk, setLastOk] = useState(0);
  const [lastError, setLastError] = useState('');
  const [known, setKnown] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [journal, setJournal] = useState(null);
  const [storageError, setStorageError] = useState('');
  const [password, setPassword] = useState('');
  const [now, setNow] = useState(Date.now());
  const alertsRef = useRef([]);
  const knownRef = useRef({});
  const mastersRef = useRef([]);
  const storedMinute = useRef({});
  const journalAt = useRef(0);

  const client = useMemo(() => (host ? createEspClient(host) : null), [host]);

  const saveMasters = useCallback(async (list, uid) => {
    mastersRef.current = list;
    setMasters(list);
    await localDb.setSetting('masters', list).catch(() => {});
    if (uid !== undefined) await localDb.setSetting('activeMaster', uid).catch(() => {});
  }, []);

  // Chargement initial : MASTER enregistrés, couveuses connues, alertes.
  useEffect(() => {
    let alive = true;
    Promise.all([
      localDb.getSetting('masters', []), localDb.getSetting('activeMaster', null), localDb.getSetting('masterHost', null),
      localDb.getAll('modules'), localDb.getAll('alerts'),
    ])
      .then(([savedMasters, savedActive, legacyHost, modules, savedAlerts]) => {
        if (!alive) return;
        let list = (savedMasters || []).filter((item) => parseHost(item.host));
        // Ancienne version : une seule adresse de MASTER, identifiant encore inconnu.
        if (!list.length && parseHost(legacyHost)) list = [{ uid: null, host: parseHost(legacyHost), name: null }];
        mastersRef.current = list;
        setMasters(list);
        const active = list.find((item) => item.uid === savedActive) || list[0];
        setActiveUid(active?.uid ?? null);
        knownRef.current = Object.fromEntries(modules.map((module) => [module.uid, module]));
        setKnown(modules);
        alertsRef.current = savedAlerts;
        setAlerts(savedAlerts);
        setHostState(active?.host || DEFAULT_HOST);
        localDb.prune().catch(() => {});
      })
      .catch((error) => {
        if (!alive) return;
        setStorageError(error.message || 'Stockage local indisponible.');
        setHostState(DEFAULT_HOST);
      });
    const timer = setInterval(() => setNow(Date.now()), 2000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  const reachable = lastOk > 0 && now - lastOk < STALE_MS;
  const connection = !host || (!lastOk && !lastError) ? 'local_connecting' : reachable ? 'local_ok' : 'local_unreachable';

  const importJournal = useCallback(async (state) => {
    const uid = moduleUid(state);
    if (!client || !uid) return;
    journalAt.current = Date.now();
    const offset = clockOffset(state.live);
    const cursorKey = `journal:${uid}`;
    try {
      const cursor = await localDb.getSetting(cursorKey, null);
      let after = cursor?.seq ?? 0;
      let journalId = cursor?.journal_id;
      let imported = 0;
      for (let page = 0; page < 50; page += 1) {
        const data = await client.getJournal(after, 60);
        if (journalId !== undefined && data.journal_id !== journalId && page === 0 && after) {
          after = 0; // journal du module réinitialisé : relecture complète
          journalId = data.journal_id;
          continue;
        }
        journalId = data.journal_id;
        const records = journalRecords(uid, data.records || [], offset);
        if (records.length) await localDb.putMany('readings', records);
        imported += records.length;
        if (!data.records?.length || data.next >= data.head) { after = data.next; break; }
        after = data.next;
      }
      await localDb.setSetting(cursorKey, { journal_id: journalId, seq: after });
      setJournal({ at: Date.now(), imported, error: offset === null ? 'Horloge de la couveuse inconnue : journal non importé.' : '' });
    } catch (error) {
      setJournal({ at: Date.now(), imported: 0, error: error.message });
    }
  }, [client]);

  // Enregistre l'état reçu : couveuses connues, mesure de la minute, alertes.
  const persist = useCallback(async (state, receivedAt) => {
    const modules = modulesFromState(state, { names: {}, reachable: true, receivedAt });
    const records = [];
    const moduleRows = [];
    modules.forEach((module) => {
      const previous = knownRef.current[module.uid];
      const minute = Math.floor(receivedAt / 60000);
      const fresh = module.online && module.live;
      if (fresh && storedMinute.current[module.uid] !== minute) {
        storedMinute.current[module.uid] = minute;
        records.push(readingRecord(module.uid, module.live, receivedAt, 'live'));
      }
      const row = {
        ...previous, uid: module.uid, hw: module.hw ?? previous?.hw ?? null, role: module.role, name: module.name ?? previous?.name ?? null,
        fw: module.fw ?? previous?.fw ?? null, masterUid: module.masterUid,
        firstSeen: previous?.firstSeen ?? receivedAt,
        lastSeen: fresh ? receivedAt : previous?.lastSeen ?? null,
        lastLive: fresh ? module.live : previous?.lastLive ?? null,
      };
      const changed = !previous || previous.role !== row.role || previous.masterUid !== row.masterUid || previous.name !== row.name;
      if (changed || records.some((record) => record.uid === module.uid)) moduleRows.push(row);
      knownRef.current[module.uid] = row;
    });
    const changes = reconcileAlerts(
      alertsRef.current.filter((alert) => modules.some((module) => module.uid === alert.uid)),
      activeConditions(modulesFromState(state, { reachable: true, receivedAt })),
      { now: receivedAt },
    );
    if (changes.length) {
      const byId = Object.fromEntries(alertsRef.current.map((alert) => [alert.id, alert]));
      changes.forEach((alert) => { byId[alert.id] = alert; });
      alertsRef.current = Object.values(byId);
      setAlerts(alertsRef.current);
      const names = Object.fromEntries(modules.map((module) => [module.uid, module.nom]));
      changes.filter((alert) => !alert.endedAt).forEach((alert) => notify.error(alert.message, names[alert.uid] ?? 'Couveuse'));
    }
    if (moduleRows.length) setKnown(Object.values(knownRef.current));
    try {
      if (records.length) await localDb.putMany('readings', records);
      if (moduleRows.length) await localDb.putMany('modules', moduleRows);
      if (changes.length) await localDb.putMany('alerts', changes);
    } catch (error) {
      setStorageError(error.message || 'Écriture locale impossible.');
    }
  }, []);

  // Le MASTER joint se fait connaître : son identifiant remplace l'adresse seule.
  const registerInfo = useCallback((moduleInfo, atHost) => {
    if (!moduleInfo?.id) return;
    const uid = String(moduleInfo.id).toLowerCase();
    const current = mastersRef.current.find((item) => item.uid === uid);
    const lan = (moduleInfo.wifi?.connected && moduleInfo.wifi.ip) || current?.lan || null;
    if (current && current.host === atHost && current.lan === lan && current.name === (moduleInfo.name ?? null)) return;
    saveMasters(upsertMaster(mastersRef.current, { uid, host: atHost, lan, name: moduleInfo.name ?? null }), uid);
    setActiveUid(uid);
  }, [saveMasters]);

  // MASTER injoignable à son adresse : l'application le cherche toute seule
  // (Wi-Fi du MASTER, dernière adresse sur la ferme, puis tout le réseau de la ferme).
  const searching = useRef(false);
  const searchMaster = useCallback(async () => {
    if (searching.current) return null;
    searching.current = true;
    try {
      const entry = mastersRef.current.find((item) => item.uid === activeUid) || null;
      const found = await findMaster({
        hosts: [DEFAULT_HOST, entry?.lan, entry?.host],
        uid: entry?.uid ?? null,
        subnets: [entry?.lan, ...mastersRef.current.map((item) => item.lan)],
      });
      if (found) {
        registerInfo(found.info, found.host);
        setHostState(found.host);
      }
      return found?.info ?? null;
    } finally {
      searching.current = false;
    }
  }, [activeUid, registerInfo]);

  // Connexion au MASTER : informations, puis flux temps réel.
  useEffect(() => {
    if (!client) return undefined;
    let alive = true;
    let unsubscribe = () => {};
    setStatus(null); setInfo(null); setLastOk(0); setLastError('');
    const onState = (state) => {
      if (!alive) return;
      const receivedAt = Date.now();
      setStatus(state);
      setLastOk(receivedAt);
      setLastError('');
      persist(state, receivedAt);
      if (state.role === 'master' && receivedAt - journalAt.current > JOURNAL_EVERY_MS) importJournal(state);
    };
    const start = async () => {
      if (!(await platform.ensureLocalNetwork())) {
        if (alive) setLastError('Autorisation « Appareils du réseau local » refusée : activez-la dans les réglages Android de l’application.');
        return;
      }
      let wsPort = 81;
      try {
        const moduleInfo = await client.getInfo();
        if (!alive) return;
        setInfo(moduleInfo);
        registerInfo(moduleInfo, client.host);
        wsPort = moduleInfo.ws_port || 81;
        onState(await client.getState());
      } catch (error) {
        if (alive) setLastError(error.message);
      }
      if (alive) unsubscribe = client.subscribe({ wsPort, onState, onError: (error) => alive && setLastError(error.message) });
    };
    journalAt.current = 0;
    start();
    return () => { alive = false; unsubscribe(); };
  }, [client, persist, importJournal, registerInfo]);

  useEffect(() => {
    if (connection !== 'local_unreachable') return undefined;
    searchMaster().catch(() => {});
    const timer = setInterval(() => { searchMaster().catch(() => {}); }, 30000);
    return () => clearInterval(timer);
  }, [connection, searchMaster]);

  const masterUid = moduleUid(status) || activeUid;
  const names = useMemo(() => Object.fromEntries(known.filter((m) => m.alias).map((m) => [m.uid, m.alias])), [known]);
  const modules = useMemo(() => {
    if (status) return modulesFromState(status, { names, reachable, receivedAt: lastOk });
    return modulesFromKnown(known, connection === 'local_connecting' ? 'local_connecting' : 'local_unreachable', activeUid);
  }, [status, reachable, names, lastOk, known, connection, activeUid]);

  const activeAlerts = useMemo(() => alerts.filter((alert) => !alert.endedAt), [alerts]);
  const modulesWithAlerts = useMemo(() => modules.map((module) => ({
    ...module, active_alarms: activeAlerts.filter((alert) => alert.uid === module.uid).length,
  })), [modules, activeAlerts]);

  const value = useMemo(() => ({
    host,
    client,
    connection,
    lastOk,
    lastError,
    status,
    info,
    masters,
    masterUid,
    modules: modulesWithAlerts,
    known,
    alerts,
    activeAlerts,
    journal,
    storageError,
    password,
    setPassword,
    // Bouton « Rechercher le MASTER » : aucune adresse à saisir.
    async findAndConnect() {
      if (!(await platform.ensureLocalNetwork())) throw new Error('Autorisez l’accès aux appareils du réseau local dans les réglages de l’application.');
      const found = await searchMaster();
      if (!found) throw new Error('Aucun MASTER trouvé : connectez cet appareil au Wi-Fi du MASTER (Couveuse-XXXX) ou au Wi-Fi de la ferme, puis réessayez.');
      return found;
    },
    // Ajoute un MASTER (ou change d'adresse) après l'avoir joint sur le réseau local.
    async addMaster(input) {
      const parsed = parseHost(input);
      if (!parsed) throw new Error('Couveuse introuvable sur ce réseau.');
      const moduleInfo = await createEspClient(parsed).getInfo();
      if (moduleInfo.id) {
        const uid = String(moduleInfo.id).toLowerCase();
        await saveMasters(upsertMaster(mastersRef.current, { uid, host: parsed, name: moduleInfo.name ?? null }), uid);
        setActiveUid(uid);
      } else {
        await saveMasters(upsertMaster(mastersRef.current, { uid: null, host: parsed, name: null }), null);
        setActiveUid(null);
      }
      setHostState(parsed);
      return moduleInfo;
    },
    // Assistant d'installation : MASTER configuré sur place, enregistré sans le
    // joindre (il redémarre ; son identifiant peut avoir été remplacé).
    async rememberMaster({ uid, host: atHost, name }) {
      const parsed = parseHost(atHost);
      if (!parsed || !uid) return;
      const key = String(uid).toLowerCase();
      await saveMasters(upsertMaster(mastersRef.current, { uid: key, host: parsed, name: name ?? null }), key);
      setActiveUid(key);
      setHostState(parsed);
    },
    // Clé de l'installation (ESP-NOW), mémorisée sur cet appareil pour être
    // donnée à chaque nouvelle couveuse.
    getInstallKey: () => localDb.getSetting('installKey', ''),
    setInstallKey: (key) => localDb.setSetting('installKey', key),
    async selectMaster(uid) {
      const entry = mastersRef.current.find((item) => item.uid === uid);
      if (!entry) return;
      await localDb.setSetting('activeMaster', uid).catch(() => {});
      setActiveUid(uid);
      setHostState(entry.host);
    },
    async removeMaster(uid) {
      const list = mastersRef.current.filter((item) => item.uid !== uid);
      const next = list[0] ?? null;
      await saveMasters(list, next?.uid ?? null);
      if (uid === masterUid) {
        setActiveUid(next?.uid ?? null);
        setHostState(next?.host ?? DEFAULT_HOST);
      }
    },
    // Nom affiché sur cet appareil uniquement (le nom du module reste inchangé).
    async rename(uid, alias) {
      const row = { ...(knownRef.current[uid] || { uid, firstSeen: Date.now() }), alias: alias.trim() || null };
      knownRef.current[uid] = row;
      setKnown(Object.values(knownRef.current));
      await localDb.put('modules', row);
    },
    async forget(uid) {
      delete knownRef.current[uid];
      setKnown(Object.values(knownRef.current));
      alertsRef.current = alertsRef.current.filter((alert) => alert.uid !== uid);
      setAlerts(alertsRef.current);
      await localDb.forgetModule(uid);
    },
    async markSeen(ids) {
      const updated = alertsRef.current.filter((alert) => ids.includes(alert.id) && !alert.seen).map((alert) => ({ ...alert, seen: true }));
      if (!updated.length) return;
      alertsRef.current = alertsRef.current.map((alert) => (ids.includes(alert.id) ? { ...alert, seen: true } : alert));
      setAlerts(alertsRef.current);
      await localDb.putMany('alerts', updated);
    },
    syncJournal: () => importJournal(status),
    async refreshInfo() {
      if (!client) return null;
      const moduleInfo = await client.getInfo();
      setInfo(moduleInfo);
      registerInfo(moduleInfo, client.host);
      return moduleInfo;
    },
    async clearLocalData() {
      await localDb.clearAll();
      knownRef.current = {};
      alertsRef.current = [];
      storedMinute.current = {};
      setKnown([]);
      setAlerts([]);
      await saveMasters(mastersRef.current, masterUid).catch(() => {});
    },
  }), [host, client, connection, lastOk, lastError, status, info, masters, masterUid, modulesWithAlerts, known, alerts,
    activeAlerts, journal, storageError, password, importJournal, saveMasters, registerInfo, searchMaster]);

  return <LocalContext.Provider value={value}>{children}</LocalContext.Provider>;
}

export function useLocal() {
  const context = useContext(LocalContext);
  if (!context) throw new Error('useLocal doit être utilisé dans LocalProvider');
  return context;
}

// Commandes locales suivies jusqu'à la confirmation réelle du module.
export function useLocalCommands(targetUid) {
  const { client, status } = useLocal();
  const [commands, setCommands] = useState({});
  const timers = useRef({});
  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), []);
  const update = (key, value) => setCommands((current) => ({ ...current, [key]: value }));
  const clearLater = (key, delay) => {
    clearTimeout(timers.current[key]);
    timers.current[key] = setTimeout(() => update(key, undefined), delay);
  };
  // Le MASTER pilote sa propre couveuse avec une cible vide ; un SLAVE est
  // désigné par son CLOUD_INCUBATOR_ID.
  const target = status && targetUid === moduleUid(status) ? '' : targetUid;

  const send = useCallback(async (key, actuator, action, { label = 'Commande', timeoutMs } = {}) => {
    if (!client) throw new Error('Aucun MASTER configuré.');
    clearTimeout(timers.current[key]);
    update(key, { status: 'pending', label });
    try {
      const { id } = await client.sendCommand(target, actuator, String(action));
      await client.waitForCommand(id, { ...(timeoutMs ? { timeoutMs } : null), onProgress: (current) => update(key, { status: current.status, label, detail: current.detail }) });
      update(key, { status: 'acknowledged', label });
      notify.success(`${label} : exécutée`, 'Confirmée par la couveuse.');
      clearLater(key, 5000);
    } catch (error) {
      update(key, { status: 'failed', label, error: error.message });
      notify.error(`${label} : non confirmée`, error.message);
      clearLater(key, 12000);
      throw error;
    }
  }, [client, target]);

  const isBusy = useCallback((key) => Boolean(commands[key]) && !['acknowledged', 'failed'].includes(commands[key].status), [commands]);
  return { commands, send, isBusy };
}
