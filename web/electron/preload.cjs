// Pont minimal entre la plateforme OFFLINE (renderer isolé, sans Node) et le
// processus principal : trois actions, aucune API Node ni IPC générique exposés.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('couveuseShell', Object.freeze({
  kind: 'electron',
  openOnline: () => ipcRenderer.send('shell:open-online'),
  closeOnline: () => ipcRenderer.send('shell:close-online'),
  openPortal: (url) => ipcRenderer.send('shell:open-portal', String(url)),
}));
