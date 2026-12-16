// Preload script for Electron app
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  version: process.versions.electron,
  config: {
    lat: process.env.LATITUDE,
    lon: process.env.LONGITUDE,
    photoIntervalSeconds: Number(process.env.PHOTO_INTERVAL || process.env.PHOTO_INTERVAL_SECONDS) || 30
  },
  getCalendarEvents: () => ipcRenderer.invoke('calendar:get-events'),
  getPhotosAlbum: () => ipcRenderer.invoke('photos:get-album')
});
