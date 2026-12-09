// Formatage des mesures et des dates (français). Une valeur absente s'affiche
// « — » : on n'invente jamais de valeur.
const number1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const number0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

export const isNum = (value) => typeof value === 'number' && Number.isFinite(value);

export function formatNumber(value, digits = 1) {
  if (!isNum(value)) return '—';
  return digits === 0 ? number0.format(value) : number1.format(value);
}

export const formatTemp = (value) => (isNum(value) ? `${formatNumber(value)} °C` : '—');
export const formatHum = (value) => (isNum(value) ? `${formatNumber(value, 0)} %` : '—');

export function toDate(value) {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatRelative(value, now = Date.now()) {
  const date = toDate(value);
  if (!date) return 'jamais';
  const seconds = Math.round((now - date.getTime()) / 1000);
  if (seconds < 10) return "à l'instant";
  if (seconds < 60) return `il y a ${seconds} s`;
  if (seconds < 3600) return `il y a ${Math.round(seconds / 60)} min`;
  if (seconds < 86400) return `il y a ${Math.round(seconds / 3600)} h`;
  if (seconds < 7 * 86400) return `il y a ${Math.round(seconds / 86400)} j`;
  return formatDateTime(date);
}

export function formatDateTime(value) {
  const date = toDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(date);
}

export function formatDate(value) {
  const date = toDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
}

export function formatTime(value) {
  const date = toDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(date);
}

// compact : sans les secondes au-delà d'une minute (cartes de mesure).
export function formatDuration(seconds, { compact = false } = {}) {
  if (!isNum(seconds) || seconds < 0) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const pad = (n) => String(n).padStart(2, '0');
  if (compact && h === 0 && m > 0) return `${m} min`;
  return h > 0 ? `${h} h ${pad(m)} min` : `${m} min ${pad(s)} s`;
}

// Adresse matérielle lisible : 24D7EB0A1B2C -> 24:D7:EB:0A:1B:2C
// CLOUD_INCUBATOR_ID abrégé (8 premiers caractères) ; l'identifiant complet
// reste disponible en infobulle ou en copie.
export const shortId = (id) => (id && /^[0-9a-f]{8}-/i.test(id) ? id.slice(0, 8).toLowerCase() : id || '—');

// Numéro de la couveuse, tel qu'affiché sur son écran : « INCUB- » suivi des
// 6 derniers caractères de l'adresse de sa carte (firmware : Identity::number()).
export function couveuseNumber(hw) {
  const clean = String(hw ?? '').replace(/[^0-9a-f]/gi, '').toUpperCase();
  return clean.length >= 6 ? `INCUB-${clean.slice(-6)}` : null;
}

// Numéro à afficher : le numéro court si l'adresse est connue, sinon l'identifiant abrégé.
export const displayNumber = (hw, id) => couveuseNumber(hw) ?? shortId(id);

export const formatMac = (hw) => (hw && /^[0-9A-F]{12}$/i.test(hw) ? hw.toUpperCase().match(/../g).join(':') : hw || '—');

export function cx(...classes) {
  return classes.filter(Boolean).join(' ');
}

// Force d'un réseau Wi-Fi en mots simples (au lieu de dBm).
export function signalLabel(rssi) {
  if (rssi == null) return '';
  if (rssi >= -60) return 'signal fort';
  if (rssi >= -72) return 'signal moyen';
  return 'signal faible';
}
