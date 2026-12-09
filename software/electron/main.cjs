// Logiciel Desktop (Electron) : un seul programme pour les plateformes OFFLINE et ONLINE.
//
// Séparation Main / Renderer :
// - ce processus principal (Node) crée les fenêtres, sert le bundle local et
//   applique les règles de sécurité ; aucun code de page n'y est exécuté ;
// - la plateforme OFFLINE (bundle dist-app/, servi par app://couveuse) tourne dans
//   un renderer isolé : contextIsolation, sandbox, aucun accès Node ; seul le pont
//   minimal de preload.cjs est exposé ;
// - la plateforme ONLINE (site Cloud distant) est chargée dans une vue séparée,
//   session distincte, sans Node ni pont applicatif (hormis « Changer de plateforme »),
//   et ne peut naviguer que sur l'origine Cloud autorisée ;
// - le portail de secours d'un module s'ouvre dans une fenêtre sans aucun pont,
//   limitée aux adresses du réseau local.
const path = require('node:path');
const fs = require('node:fs');

const {
  app, BrowserWindow, Menu, WebContentsView, ipcMain, protocol, session, shell,
} = require('electron');

const { isAllowedCloudUrl, isPrivateUrl, CLOUD_URL } = require('./policy.cjs');

const APP_SCHEME = 'app';
const APP_HOST = 'couveuse';
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
const DIST = path.resolve(__dirname, '..', 'dist-app');
const CLOUD_PARTITION = 'persist:cloud';
const PORTAL_PARTITION = 'portal';

// Bundle local : schéma standard (stockage IndexedDB, Origin « app://couveuse »
// accepté par le firmware). Il n'est pas déclaré « secure » : les modules ESP32 ne
// parlent que HTTP en clair sur le réseau local, ce qui serait du contenu mixte.
protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, supportFetchAPI: true, stream: true } },
]);

// Une seule instance : un second lancement ramène la fenêtre existante.
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // Modules ESP32 du réseau local uniquement (vérifié en plus par onBeforeRequest).
  "connect-src 'self' http: ws:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-src 'none'",
  "form-action 'none'",
].join('; ');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

function serveBundle(request) {
  const url = new URL(request.url);
  if (url.host !== APP_HOST) return new Response('Introuvable', { status: 404 });
  const relative = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  const file = path.resolve(DIST, `.${relative}`);
  // Jamais en dehors du bundle (../).
  if (!file.startsWith(`${DIST}${path.sep}`) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return new Response('Introuvable', { status: 404 });
  }
  const headers = {
    'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
  };
  if (file.endsWith('.html')) headers['Content-Security-Policy'] = CSP;
  return new Response(fs.readFileSync(file), { headers });
}

let mainWindow = null;
let cloudView = null;

const baseWebPreferences = {
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  sandbox: true,
  webSecurity: true,
  allowRunningInsecureContent: false,
  webviewTag: false,
  spellcheck: false,
};

// Toute nouvelle fenêtre est refusée ; un lien Cloud reste dans la vue Cloud, un
// lien https externe (documentation…) s'ouvre dans le navigateur du système.
function denyWindows(contents, { allowCloud = false } = {}) {
  contents.setWindowOpenHandler(({ url }) => {
    if (allowCloud && isAllowedCloudUrl(url)) contents.loadURL(url);
    else if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function guardNavigation(contents, allowed) {
  const block = (event, url) => {
    if (!allowed(url)) event.preventDefault();
  };
  contents.on('will-navigate', block);
  contents.on('will-redirect', block);
  contents.on('will-attach-webview', (event) => event.preventDefault());
}

function layoutCloud() {
  if (!mainWindow || !cloudView) return;
  const [width, height] = mainWindow.getContentSize();
  cloudView.setBounds({ x: 0, y: 0, width, height });
}

function openOnline() {
  if (!mainWindow) return;
  if (!cloudView) {
    cloudView = new WebContentsView({
      webPreferences: {
        ...baseWebPreferences,
        partition: CLOUD_PARTITION,
        preload: path.join(__dirname, 'preload-cloud.cjs'),
      },
    });
    const contents = cloudView.webContents;
    guardNavigation(contents, isAllowedCloudUrl);
    denyWindows(contents, { allowCloud: true });
    contents.loadURL(CLOUD_URL);
  }
  mainWindow.contentView.addChildView(cloudView);
  layoutCloud();
  cloudView.webContents.focus();
}

// Retour à l'application : la vue Cloud est masquée, sa session conservée.
// Destination fixe (jamais fournie par la page distante).
const LOCAL_ROUTES = { choice: '#/?choisir=1', setup: '#/offline/ajout' };
function closeOnline(route = 'choice') {
  if (mainWindow && cloudView) mainWindow.contentView.removeChildView(cloudView);
  mainWindow?.webContents.executeJavaScript(`window.location.hash = ${JSON.stringify(LOCAL_ROUTES[route])}`).catch(() => {});
  mainWindow?.webContents.focus();
}

function openPortal(url) {
  if (!isPrivateUrl(url)) return;
  const portal = new BrowserWindow({
    parent: mainWindow ?? undefined,
    width: 900,
    height: 760,
    title: 'Portail de secours',
    autoHideMenuBar: true,
    webPreferences: { ...baseWebPreferences, partition: PORTAL_PARTITION },
  });
  const origin = new URL(url).origin;
  guardNavigation(portal.webContents, (next) => {
    try { return new URL(next).origin === origin; } catch { return false; }
  });
  denyWindows(portal.webContents);
  portal.loadURL(url);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 900,
    minHeight: 600,
    title: 'Smart Incubator',
    show: false,
    autoHideMenuBar: true,
    webPreferences: { ...baseWebPreferences, preload: path.join(__dirname, 'preload.cjs') },
  });
  const contents = mainWindow.webContents;
  guardNavigation(contents, (url) => url.startsWith(`${APP_ORIGIN}/`));
  denyWindows(contents);
  mainWindow.on('resize', layoutCloud);
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => { mainWindow = null; cloudView = null; });
  mainWindow.loadURL(`${APP_ORIGIN}/index.html`);
}

// Ponts IPC : seuls les messages de la fenêtre principale (ou, pour closeOnline,
// de la vue Cloud) sont acceptés.
function fromMain(event) {
  return mainWindow && event.sender === mainWindow.webContents && event.senderFrame?.url.startsWith(`${APP_ORIGIN}/`);
}
function fromCloud(event) {
  return cloudView && event.sender === cloudView.webContents;
}

function setupSessions() {
  const local = session.defaultSession;
  local.protocol.handle(APP_SCHEME, serveBundle);
  // Défense en profondeur : la plateforme OFFLINE ne joint que le bundle et le réseau local.
  local.webRequest.onBeforeRequest((details, callback) => {
    const { url } = details;
    const ok = url.startsWith(`${APP_ORIGIN}/`) || url.startsWith('devtools://') || url.startsWith('data:') || url.startsWith('blob:')
      || isPrivateUrl(url);
    callback({ cancel: !ok });
  });
  // Autorisations : accès au réseau local pour l'application, rien d'autre.
  const LOCAL_PERMISSIONS = new Set(['local-network-access', 'local-network', 'loopback-network', 'clipboard-sanitized-write']);
  local.setPermissionRequestHandler((contents, permission, callback, details) => {
    const origin = details?.requestingUrl ? new URL(details.requestingUrl).origin : '';
    callback(origin === APP_ORIGIN && LOCAL_PERMISSIONS.has(permission));
  });
  local.setPermissionCheckHandler((contents, permission, requestingOrigin) => requestingOrigin === APP_ORIGIN && LOCAL_PERMISSIONS.has(permission));

  const cloud = session.fromPartition(CLOUD_PARTITION);
  cloud.webRequest.onBeforeRequest({ urls: ['http://*/*'] }, (details, callback) => {
    // Le site Cloud est servi en HTTPS ; aucune requête en clair, sauf un Cloud
    // de développement explicitement configuré en http://localhost.
    callback({ cancel: !isAllowedCloudUrl(details.url) });
  });
  cloud.setPermissionRequestHandler((contents, permission, callback) => callback(permission === 'clipboard-sanitized-write'));
  cloud.setPermissionCheckHandler((contents, permission) => permission === 'clipboard-sanitized-write');

  const portal = session.fromPartition(PORTAL_PARTITION);
  portal.setPermissionRequestHandler((contents, permission, callback) => callback(false));
  portal.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !isPrivateUrl(details.url) }));
}

function setupMenu() {
  const template = [
    {
      label: 'Application',
      submenu: [
        { label: 'Changer de plateforme', accelerator: 'CmdOrCtrl+Shift+M', click: () => closeOnline() },
        { label: 'Ajouter une couveuse', click: () => closeOnline('setup') },
        { type: 'separator' },
        { role: 'reload', label: 'Recharger' },
        { role: 'togglefullscreen', label: 'Plein écran' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools', label: 'Outils de développement' }]),
        { type: 'separator' },
        { role: 'quit', label: 'Quitter' },
      ],
    },
    { label: 'Édition', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

ipcMain.on('shell:open-online', (event) => { if (fromMain(event)) openOnline(); });
ipcMain.on('shell:close-online', (event) => { if (fromMain(event) || fromCloud(event)) closeOnline(); });
ipcMain.on('shell:open-setup', (event) => { if (fromCloud(event)) closeOnline('setup'); });
ipcMain.on('shell:open-portal', (event, url) => { if (fromMain(event) && typeof url === 'string') openPortal(url); });

// Toute webContents créée ailleurs (devtools exclus) hérite des mêmes interdictions.
app.on('web-contents-created', (event, contents) => {
  contents.on('will-attach-webview', (attachEvent) => attachEvent.preventDefault());
});

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.whenReady().then(() => {
  setupSessions();
  setupMenu();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
