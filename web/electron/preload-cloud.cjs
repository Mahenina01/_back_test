// Site Cloud distant : seule action exposée, revenir au choix de plateforme.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('couveuseShell', Object.freeze({
  kind: 'electron',
  closeOnline: () => ipcRenderer.send('shell:close-online'),
}));
