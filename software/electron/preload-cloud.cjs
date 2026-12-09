// Site Cloud distant : seules actions exposées, revenir au choix de plateforme
// ou ouvrir l'assistant « Ajouter une couveuse » de l'application (aucune donnée transmise).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('couveuseShell', Object.freeze({
  kind: 'electron',
  closeOnline: () => ipcRenderer.send('shell:close-online'),
  openSetup: () => ipcRenderer.send('shell:open-setup'),
}));
