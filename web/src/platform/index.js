// Détection de l'environnement d'exécution et passage entre plateformes.
// - web      : site Cloud ouvert dans un navigateur (comportement historique)
// - electron : logiciel Desktop (pont sécurisé exposé par electron/preload.cjs)
// - android  : APK Capacitor
// Le choix de plateforme (OFFLINE / ONLINE) ne touche jamais aux données
// locales, aux modules ni à la session Cloud.
const MODE_KEY = 'platform.lastMode';
const AUTO_KEY = 'platform.autoOpen';
const IS_APP_BUILD = import.meta.env.VITE_PLATFORM === 'app';
const IN_APP_KEY = 'platform.inAppWindow';

// Site en ligne affiché DANS l'APK (fenêtre intégrée, sans accès à l'application) :
// l'APK l'ouvre avec ?app=android. Retenu pour la session, car l'adresse change
// ensuite (connexion, navigation).
export const IN_APP_PARAM = 'app';
// Page dont le chargement ferme la fenêtre intégrée et ramène au choix du mode
// (voir successUrlPatterns dans capacitorCloud.js).
export const LEAVE_PATH = '/changer-de-mode';

function detectInAppWindow() {
  if (typeof window === 'undefined' || IS_APP_BUILD) return false;
  try {
    if (new URLSearchParams(window.location.search).get(IN_APP_PARAM) === 'android') sessionStorage.setItem(IN_APP_KEY, '1');
    return sessionStorage.getItem(IN_APP_KEY) === '1';
  } catch {
    return false;
  }
}

function detectKind() {
  if (typeof window === 'undefined') return 'web';
  if (window.couveuseShell?.kind === 'electron') return 'electron';
  if (window.Capacitor?.isNativePlatform?.()) return window.Capacitor.getPlatform?.() || 'android';
  return IS_APP_BUILD ? 'app-preview' : 'web';
}

export const CLOUD_URL = (import.meta.env.VITE_CLOUD_URL || 'https://esp32-led-control-sage.vercel.app').replace(/\/$/, '');

export const platform = {
  kind: detectKind(),
  isAppBuild: IS_APP_BUILD,
  inAppWindow: detectInAppWindow(),
  version: import.meta.env.VITE_APP_VERSION || 'dev',
  // Application (APK / Desktop) : y compris le site en ligne affiché par le
  // logiciel Desktop ou dans l'APK, qui doit proposer le retour au choix du mode.
  get isShell() { return IS_APP_BUILD || this.kind === 'electron' || this.inAppWindow; },

  getLastMode() {
    try { return localStorage.getItem(MODE_KEY); } catch { return null; }
  },
  setLastMode(mode) {
    try {
      if (mode) localStorage.setItem(MODE_KEY, mode);
      else localStorage.removeItem(MODE_KEY);
    } catch { /* stockage indisponible : le choix ne sera simplement pas mémorisé */ }
  },

  // Ouvrir directement le dernier mode au démarrage (désactivable).
  getAutoOpen() {
    try { return localStorage.getItem(AUTO_KEY) !== 'false'; } catch { return true; }
  },
  setAutoOpen(on) {
    try { localStorage.setItem(AUTO_KEY, on ? 'true' : 'false'); } catch { /* non mémorisé */ }
  },

  // Android 17+ : autorisation « réseau local » requise pour joindre les modules.
  async ensureLocalNetwork() {
    if (this.kind !== 'android') return true;
    const { ensureLocalNetworkPermission } = await import('./localNetwork.js');
    return ensureLocalNetworkPermission();
  },

  // Portail de secours d'un module (page servie par l'ESP32, réseau local).
  async openPortal(url) {
    if (this.kind === 'electron') return window.couveuseShell.openPortal(url);
    if (this.kind === 'android' || this.kind === 'ios') {
      const { openPortal } = await import('./capacitorCloud.js');
      return openPortal(url);
    }
    window.open(url, '_blank', 'noopener');
    return undefined;
  },

  // Ouvre la plateforme Cloud DANS l'application (jamais le navigateur externe).
  async openOnline() {
    this.setLastMode('online');
    if (this.kind === 'electron') return window.couveuseShell.openOnline();
    if (this.kind === 'android' || this.kind === 'ios') {
      const { openCloud } = await import('./capacitorCloud.js');
      return openCloud(CLOUD_URL);
    }
    // Aperçu navigateur du build application : même onglet.
    window.location.assign(CLOUD_URL);
    return undefined;
  },

  openOffline() {
    this.setLastMode('offline');
    if (IS_APP_BUILD) window.location.hash = '#/offline';
  },

  openModeSelection() {
    // Dans l'APK : charger la page de sortie ; l'application ferme alors la
    // fenêtre intégrée et affiche le choix du mode.
    if (this.inAppWindow) { window.location.assign(LEAVE_PATH); return; }
    if (this.kind === 'electron') window.couveuseShell.closeOnline?.();
    if (IS_APP_BUILD) window.location.hash = '#/?choisir=1';
  },
};
