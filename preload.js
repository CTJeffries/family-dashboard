// Preload script for Electron app (kept self-contained for Electron sandbox compatibility)
const { contextBridge, ipcRenderer } = require('electron');

function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseBoolean(value) {
  return String(value || '').trim().toLowerCase() === 'true';
}

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  version: process.versions.electron,
  config: {
    lat: process.env.LATITUDE || '',
    lon: process.env.LONGITUDE || '',
    photoIntervalSeconds: parsePositiveInt(
      process.env.PHOTO_INTERVAL || process.env.PHOTO_INTERVAL_SECONDS,
      30
    ),
    nightModeStart: process.env.NIGHT_MODE_START || '',
    nightModeEnd: process.env.NIGHT_MODE_END || '',
    nightGalleryIntervalSeconds: parsePositiveInt(
      process.env.NIGHT_GALLERY_INTERVAL || process.env.NIGHT_GALLERY_INTERVAL_SECONDS,
      60
    ),
    fadeTransitions: parseBoolean(process.env.FADE_TRANSITIONS),
    forceNightMode: parseBoolean(process.env.FORCE_NIGHT_MODE)
  },
  getCalendarEvents: () => ipcRenderer.invoke('calendar:get-events'),
  getPhotosAlbum: () => ipcRenderer.invoke('photos:get-album'),
  getNightGallery: () => ipcRenderer.invoke('photos:get-night-gallery')
});
