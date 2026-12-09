// Règles de l'assistant « Ajouter une couveuse » (testées sans interface).

// Parcours du projet de référence : rôle et nom → alimentation → connexion au
// point d'accès de la couveuse → (MASTER : réseau) → configuration → retour.
// Un SLAVE n'a rien à saisir : ni Wi-Fi, ni clé, ni identifiant.
export function flow({ role }) {
  const steps = ['identity', 'power', 'connect'];
  if (role === 'master') steps.push('network');
  steps.push('apply', 'back', 'done');
  return steps;
}

// Clé de l'installation (ESP-NOW) : 32 octets aléatoires, 64 caractères hexadécimaux.
// Générée par l'application pour le premier MASTER, jamais affichée.
export function randomKey(random = (bytes) => crypto.getRandomValues(bytes)) {
  const bytes = random(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Même contrôle que le firmware (MeshLink::saveMeshKey) : 64 hex, non nulle.
export function validInstallKey(key) {
  const value = String(key || '').trim();
  return /^[0-9a-f]{64}$/i.test(value) && !/^0+$/.test(value);
}

// MASTER de rattachement d'un SLAVE : celui auquel l'application est connectée,
// sinon le seul connu. Plusieurs MASTER sans connexion : l'utilisateur choisit.
export function defaultMaster(masters, currentUid) {
  const known = (masters || []).filter((item) => item.uid);
  if (known.some((item) => item.uid === currentUid)) return currentUid;
  return known.length === 1 ? known[0].uid : '';
}

// Point d'accès : mêmes règles que le firmware (net.cpp handleApSave).
const PRINTABLE = /^[\x20-\x7e]*$/;
export function apNameError(value) {
  const name = String(value || '').trim();
  if (!name) return '';
  return name.length > 32 || !PRINTABLE.test(name) ? '1 à 32 caractères, sans accents' : '';
}
export function apPassError(value) {
  if (!value) return '';
  return value.length < 8 || value.length > 63 || !PRINTABLE.test(value) ? '8 à 63 caractères, sans accents' : '';
}

// Nom de réseau proposé à partir du nom de la couveuse (sans accents).
export function suggestApName(name) {
  const plain = String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '').trim();
  return `Couveuse ${plain || 'MASTER'}`.slice(0, 32).trim();
}
