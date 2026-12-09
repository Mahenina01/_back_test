// Règles de l'assistant « Ajouter une couveuse » (testées sans interface).

// Étapes selon le rôle : le Wi-Fi de la ferme ne concerne que le MASTER.
export function flow({ role }) {
  const steps = ['identity', 'power', 'connect'];
  if (role === 'master') steps.push('wifi');
  steps.push('apply', 'back', 'done');
  return steps;
}

// Clé de l'installation (ESP-NOW) : 32 octets aléatoires, 64 caractères hexadécimaux.
export function randomKey(random = (bytes) => crypto.getRandomValues(bytes)) {
  const bytes = random(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Même contrôle que le firmware (MeshLink::saveMeshKey) : 64 hex, non nulle.
export function validInstallKey(key) {
  const value = String(key || '').trim();
  return /^[0-9a-f]{64}$/i.test(value) && !/^0+$/.test(value);
}
