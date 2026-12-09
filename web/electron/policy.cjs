// Règles de navigation du logiciel Desktop (testées dans policy.test.js).
const CLOUD_URL = (process.env.COUVEUSE_CLOUD_URL || 'https://esp32-led-control-sage.vercel.app').replace(/\/$/, '');
const CLOUD_ORIGIN = new URL(CLOUD_URL).origin;

// Adresses privées (RFC 1918), boucle locale, lien local et noms mDNS « .local » :
// mêmes règles que src/services/local/espClient.js.
const PRIVATE_HOST = /^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|127\.\d+\.\d+\.\d+|localhost|[a-z0-9-]+\.local)$/i;

function parse(url) {
  try { return new URL(url); } catch { return null; }
}

// Module ESP32 du réseau local (HTTP ou WebSocket en clair, pas d'identifiants dans l'URL).
function isPrivateUrl(url) {
  const parsed = parse(url);
  return Boolean(parsed && ['http:', 'ws:'].includes(parsed.protocol) && !parsed.username && !parsed.password
    && PRIVATE_HOST.test(parsed.hostname));
}

// Site Cloud : uniquement l'origine configurée (HTTPS en production).
function isAllowedCloudUrl(url, origin = CLOUD_ORIGIN) {
  const parsed = parse(url);
  return Boolean(parsed && parsed.origin === origin && !parsed.username && !parsed.password);
}

module.exports = { CLOUD_URL, CLOUD_ORIGIN, isPrivateUrl, isAllowedCloudUrl };
