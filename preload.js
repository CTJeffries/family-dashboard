// Preload script for Electron app
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  version: process.versions.electron,
  config: {
    lat: process.env.LATITUDE,
    lon: process.env.LONGITUDE,
    photoIntervalSeconds: Number(process.env.PHOTO_INTERVAL || process.env.PHOTO_INTERVAL_SECONDS) || 30,
    nightModeStart: process.env.NIGHT_MODE_START || '',
    nightModeEnd: process.env.NIGHT_MODE_END || '',
    nightGalleryIntervalSeconds: Number(process.env.NIGHT_GALLERY_INTERVAL || process.env.NIGHT_GALLERY_INTERVAL_SECONDS) || 60,
    fadeTransitions: String(process.env.FADE_TRANSITIONS || '').toLowerCase() === 'true'
  },
  getCalendarEvents: () => ipcRenderer.invoke('calendar:get-events'),
  getPhotosAlbum: () => ipcRenderer.invoke('photos:get-album'),
  getNightGallery: () => ipcRenderer.invoke('photos:get-night-gallery')
});
