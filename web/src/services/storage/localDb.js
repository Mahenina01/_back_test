// Stockage local de la plateforme OFFLINE (IndexedDB de l'appareil).
// Séparé du stockage du firmware (NVS / LittleFS des modules) et de la base Cloud :
// rien n'est synchronisé automatiquement vers le Cloud.
const DB_NAME = 'couveuse-offline';
const DB_VERSION = 2;
export const RETENTION_DAYS = 30;

let dbPromise = null;

function promisify(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function openDb(factory = globalThis.indexedDB) {
  if (!factory) return Promise.reject(new Error('Stockage local (IndexedDB) indisponible sur cet appareil.'));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = factory.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = (event) => {
        const db = request.result;
        // v2 : les couveuses sont désignées par leur CLOUD_INCUBATOR_ID (uid),
        // plus par l'adresse matérielle de leur module.
        if (event.oldVersion < 2) {
          ['modules', 'readings', 'alerts'].forEach((store) => {
            if (db.objectStoreNames.contains(store)) db.deleteObjectStore(store);
          });
          // Couveuses connues : nom local, rôle, MASTER, dernière apparition.
          db.createObjectStore('modules', { keyPath: 'uid' });
          // Mesures : une par couveuse et par minute (clé [uid, t] : pas de doublon).
          db.createObjectStore('readings', { keyPath: ['uid', 't'] });
          const alerts = db.createObjectStore('alerts', { keyPath: 'id' });
          alerts.createIndex('uid', 'uid');
        }
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => { dbPromise = null; reject(request.error); };
    });
  }
  return dbPromise;
}

async function tx(stores, mode, work) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(stores, mode);
    let result;
    Promise.resolve(work(transaction)).then((value) => { result = value; }, reject);
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error('Transaction annulée'));
  });
}

export const localDb = {
  getAll: (store) => tx([store], 'readonly', (t) => promisify(t.objectStore(store).getAll())),
  get: (store, key) => tx([store], 'readonly', (t) => promisify(t.objectStore(store).get(key))),
  put: (store, value) => tx([store], 'readwrite', (t) => promisify(t.objectStore(store).put(value))),
  delete: (store, key) => tx([store], 'readwrite', (t) => promisify(t.objectStore(store).delete(key))),
  putMany: (store, values) => tx([store], 'readwrite', (t) => {
    const os = t.objectStore(store);
    values.forEach((value) => os.put(value));
    return values.length;
  }),

  async getSetting(key, fallback = null) {
    const row = await this.get('kv', key);
    return row === undefined ? fallback : row.value;
  },
  setSetting: (key, value) => localDb.put('kv', { key, value }),

  // Mesures d'une couveuse entre deux instants (ms), triées par date.
  readings: (uid, from, to = Date.now()) => tx(['readings'], 'readonly', (t) => promisify(
    t.objectStore('readings').getAll(IDBKeyRange.bound([uid, from], [uid, to])),
  )),

  async countReadings() {
    return tx(['readings'], 'readonly', (t) => promisify(t.objectStore('readings').count()));
  },

  // Supprime les mesures plus anciennes que la durée de conservation.
  async prune(now = Date.now()) {
    const limit = now - RETENTION_DAYS * 86400e3;
    const modules = await this.getAll('modules');
    return tx(['readings'], 'readwrite', (t) => {
      const os = t.objectStore('readings');
      modules.forEach((module) => os.delete(IDBKeyRange.bound([module.uid, 0], [module.uid, limit])));
    });
  },

  async forgetModule(uid) {
    return tx(['modules', 'readings', 'alerts'], 'readwrite', async (t) => {
      t.objectStore('modules').delete(uid);
      t.objectStore('readings').delete(IDBKeyRange.bound([uid, 0], [uid, Number.MAX_SAFE_INTEGER]));
      const keys = await promisify(t.objectStore('alerts').index('uid').getAllKeys(uid));
      keys.forEach((key) => t.objectStore('alerts').delete(key));
    });
  },

  async exportAll() {
    const [modules, readings, alerts] = await Promise.all(['modules', 'readings', 'alerts'].map((store) => this.getAll(store)));
    return { format: 'couveuse-offline', version: 2, exported_at: new Date().toISOString(), modules, readings, alerts };
  },

  clearAll: () => tx(['modules', 'readings', 'alerts', 'kv'], 'readwrite', (t) => {
    ['modules', 'readings', 'alerts', 'kv'].forEach((store) => t.objectStore(store).clear());
  }),

  async usage() {
    try { return await navigator.storage?.estimate?.(); } catch { return null; }
  },
};
