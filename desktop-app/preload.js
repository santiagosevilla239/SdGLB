const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('weighing', {
  status: () => ipcRenderer.invoke('weighing:status'),
  online: () => ipcRenderer.invoke('weighing:online')
});
