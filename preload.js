// Preload script for Electron app
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  version: process.versions.electron,
  config: {
    lat: process.env.LATITUDE,
    lon: process.env.LONGITUDE
  },
  getCalendarEvents: () => ipcRenderer.invoke('calendar:get-events')
});
