const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  listDisks: () => ipcRenderer.invoke('list-disks'),
  startShredding: (diskId) => ipcRenderer.invoke('start-shredding', diskId),
  onLog: (callback) => {
    ipcRenderer.removeAllListeners('shredding-log');
    ipcRenderer.on('shredding-log', (_event, value) => callback(value));
  },
  onProgress: (callback) => {
    ipcRenderer.removeAllListeners('shredding-progress');
    ipcRenderer.on('shredding-progress', (_event, value) => callback(value));
  },
  onStatus: (callback) => {
    ipcRenderer.removeAllListeners('shredding-status');
    ipcRenderer.on('shredding-status', (_event, value) => callback(value));
  },
});
