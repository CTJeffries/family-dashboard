const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

function loadPreloadWithEnv(envOverrides) {
  const preloadPath = path.resolve(__dirname, '../src/preload/preload.js');
  const savedEnv = {};
  const keys = [
    'LATITUDE', 'LONGITUDE', 'PHOTO_INTERVAL', 'PHOTO_INTERVAL_SECONDS',
    'NIGHT_MODE_START', 'NIGHT_MODE_END', 'NIGHT_GALLERY_INTERVAL',
    'NIGHT_GALLERY_INTERVAL_SECONDS', 'FADE_TRANSITIONS', 'FORCE_NIGHT_MODE',
    'FORCE_RADAR', 'WEATHER_EFFECTS', 'WEATHER_EFFECTS_LIGHTWEIGHT', 'WEATHER_EFFECTS_MODE', 'FORCE_WEATHER_EFFECT'
  ];

  for (const key of keys) {
    savedEnv[key] = process.env[key];
    if (Object.prototype.hasOwnProperty.call(envOverrides, key)) {
      if (envOverrides[key] === undefined) delete process.env[key];
      else process.env[key] = envOverrides[key];
    } else {
      delete process.env[key];
    }
  }

  let exposedName = null;
  let exposedApi = null;
  const invokedCalls = [];
  const originalLoad = Module._load;

  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return {
        contextBridge: {
          exposeInMainWorld(name, api) {
            exposedName = name;
            exposedApi = api;
          }
        },
        ipcRenderer: {
          invoke(channel, ...args) {
            invokedCalls.push({ channel, args });
            return Promise.resolve({ channel, args });
          }
        }
      };
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  delete require.cache[preloadPath];
  try {
    require(preloadPath);
  } finally {
    Module._load = originalLoad;
    delete require.cache[preloadPath];
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }

  return { exposedName, exposedApi, invokedCalls };
}

test('preload exposes defaults when env vars are missing or invalid', async () => {
  const { exposedName, exposedApi, invokedCalls } = loadPreloadWithEnv({
    PHOTO_INTERVAL: '-10',
    NIGHT_GALLERY_INTERVAL: 'not-a-number',
    FADE_TRANSITIONS: 'no'
  });

  assert.equal(exposedName, 'electronAPI');
  assert.deepEqual(exposedApi.config, {
    lat: '',
    lon: '',
    photoIntervalSeconds: 30,
    nightModeStart: '',
    nightModeEnd: '',
    nightGalleryIntervalSeconds: 60,
    fadeTransitions: false,
    forceNightMode: false,
    forceRadar: false,
    weatherEffects: true,
    weatherEffectsLightweight: false,
    weatherEffectsMode: 'normal',
    forceWeatherEffect: ''
  });

  await exposedApi.getCalendarEvents('America/Chicago');
  await exposedApi.getWeatherAlerts();
  await exposedApi.getPhotosAlbum();
  await exposedApi.getNightGallery();
  await exposedApi.getPhotoHeaderBrightness('placeholder-background.jpg', 0.5625);
  await exposedApi.getPhotoDetails('https://lh3.googleusercontent.com/pw/ABC=s3840');
  assert.deepEqual(invokedCalls, [
    { channel: 'calendar:get-events', args: ['America/Chicago'] },
    { channel: 'weather:get-alerts', args: [] },
    { channel: 'photos:get-album', args: [] },
    { channel: 'photos:get-night-gallery', args: [] },
    { channel: 'photos:get-header-brightness', args: ['placeholder-background.jpg', 0.5625] },
    { channel: 'photos:get-details', args: ['https://lh3.googleusercontent.com/pw/ABC=s3840'] }
  ]);
});

test('preload parses valid config values and boolean flags', () => {
  const { exposedApi } = loadPreloadWithEnv({
    LATITUDE: '40.7128',
    LONGITUDE: '-74.0060',
    PHOTO_INTERVAL: '45',
    NIGHT_MODE_START: '21:00',
    NIGHT_MODE_END: '07:00',
    NIGHT_GALLERY_INTERVAL: '90',
    FADE_TRANSITIONS: 'TRUE',
    FORCE_NIGHT_MODE: 'true',
    FORCE_RADAR: 'true',
    WEATHER_EFFECTS: 'false',
    WEATHER_EFFECTS_LIGHTWEIGHT: 'true',
    FORCE_WEATHER_EFFECT: ' Fog '
  });

  assert.deepEqual(exposedApi.config, {
    lat: '40.7128',
    lon: '-74.0060',
    photoIntervalSeconds: 45,
    nightModeStart: '21:00',
    nightModeEnd: '07:00',
    nightGalleryIntervalSeconds: 90,
    fadeTransitions: true,
    forceNightMode: true,
    forceRadar: true,
    weatherEffects: false,
    weatherEffectsLightweight: true,
    weatherEffectsMode: 'light',
    forceWeatherEffect: 'fog'
  });
});

test('preload resolves WEATHER_EFFECTS_MODE for normal, pi, light, and fallback', () => {
  assert.equal(
    loadPreloadWithEnv({ WEATHER_EFFECTS_MODE: 'pi' }).exposedApi.config.weatherEffectsMode,
    'pi'
  );
  assert.equal(
    loadPreloadWithEnv({ WEATHER_EFFECTS_MODE: ' PI ', WEATHER_EFFECTS_LIGHTWEIGHT: 'true' }).exposedApi.config.weatherEffectsMode,
    'pi'
  );
  assert.equal(
    loadPreloadWithEnv({ WEATHER_EFFECTS_MODE: 'lightweight' }).exposedApi.config.weatherEffectsMode,
    'light'
  );
  assert.equal(
    loadPreloadWithEnv({ WEATHER_EFFECTS_MODE: 'normal', WEATHER_EFFECTS_LIGHTWEIGHT: 'true' }).exposedApi.config.weatherEffectsMode,
    'normal'
  );
  assert.equal(
    loadPreloadWithEnv({ WEATHER_EFFECTS_MODE: 'unknown', WEATHER_EFFECTS_LIGHTWEIGHT: 'true' }).exposedApi.config.weatherEffectsMode,
    'light'
  );
});
