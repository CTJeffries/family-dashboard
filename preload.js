// Preload script for Electron app (kept self-contained for Electron sandbox compatibility)
const { contextBridge, ipcRenderer } = require('electron');

function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseBoolean(value, fallback = false) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return fallback;
  }
  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return fallback;
}

function parseWeatherEffectsMode(value, lightweightFallback = false) {
  const normalized = String(value || '').trim().toLowerCase();
  if (normalized === 'normal' || normalized === 'pi' || normalized === 'light') {
    return normalized;
  }
  if (normalized === 'lightweight') {
    return 'light';
  }
  return lightweightFallback ? 'light' : 'normal';
}

const weatherEffectsLightweight = parseBoolean(process.env.WEATHER_EFFECTS_LIGHTWEIGHT, false);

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
    fadeTransitions: parseBoolean(process.env.FADE_TRANSITIONS, false),
    forceNightMode: parseBoolean(process.env.FORCE_NIGHT_MODE, false),
    forceRadar: parseBoolean(process.env.FORCE_RADAR, false),
    weatherEffects: parseBoolean(process.env.WEATHER_EFFECTS, true),
    weatherEffectsLightweight,
    weatherEffectsMode: parseWeatherEffectsMode(process.env.WEATHER_EFFECTS_MODE, weatherEffectsLightweight),
    forceWeatherEffect: String(process.env.FORCE_WEATHER_EFFECT || '').trim().toLowerCase()
  },
  getCalendarEvents: (timeZone) => ipcRenderer.invoke('calendar:get-events', timeZone),
  getWeatherAlerts: () => ipcRenderer.invoke('weather:get-alerts'),
  getPhotosAlbum: () => ipcRenderer.invoke('photos:get-album'),
  getNightGallery: () => ipcRenderer.invoke('photos:get-night-gallery'),
  getPhotoHeaderBrightness: (imageUrl, viewportAspect) =>
    ipcRenderer.invoke('photos:get-header-brightness', imageUrl, viewportAspect),
  getPhotoDetails: (imageUrl) => ipcRenderer.invoke('photos:get-details', imageUrl)
});
