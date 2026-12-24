const fs = require('fs');
const path = require('path');
const { loadEnvFile } = require('./env');

const PROJECT_ROOT = path.resolve(__dirname, '../..');
const RENDERER_DIR = path.resolve(__dirname, '../renderer');
const ASSETS_DIR = path.join(PROJECT_ROOT, 'assets');

loadEnvFile(path.join(PROJECT_ROOT, '.env'));

const { app, BrowserWindow, ipcMain, nativeImage, powerSaveBlocker } = require('electron');
const { loadCalendarEvents } = require('./services/calendar');
const { fetchWeatherAlerts } = require('./services/weather-alerts');
const {
  GOOGLE_PHOTOS_PW_PATTERN,
  fetchGooglePhotosAlbum,
  fetchPhotoDetails,
  normalizePhotoUrls,
  toThumbnailPhotoUrl,
  analyzeHeaderBrightness
} = require('./services/photos');

const SCRAPER_LOAD_TIMEOUT_MS = 30000;
const SCRAPER_SCROLL_DEADLINE_MS = 60000;

const isDevFlag = process.argv.includes('--dev') || process.env.DEV === 'true';
const isKiosk = !isDevFlag && (
  app.isPackaged ||
  process.argv.includes('--kiosk') ||
  process.env.KIOSK === 'true'
);

if (process.argv.includes('--night-mode')) {
  process.env.FORCE_NIGHT_MODE = 'true';
}

if (process.argv.includes('--radar')) {
  process.env.FORCE_RADAR = 'true';
}

const weatherEffectArg = process.argv.find(arg => arg.startsWith('--weather-effect='));
if (weatherEffectArg) {
  process.env.FORCE_WEATHER_EFFECT = weatherEffectArg.slice('--weather-effect='.length);
}

const weatherEffectModeArg = process.argv.find(arg => arg.startsWith('--weather-effect-mode='));
if (weatherEffectModeArg) {
  process.env.WEATHER_EFFECTS_MODE = weatherEffectModeArg.slice('--weather-effect-mode='.length);
}

// Enable GPU compositing/rasterization (especially important on Raspberry Pi)
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
}

let mainWindow = null;
let powerSaveBlockerId = null;

function createWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return mainWindow;
  }

  const windowOptions = isKiosk
    ? {
        fullscreen: true,
        kiosk: true,
        frame: false,
        autoHideMenuBar: true,
        alwaysOnTop: false
      }
    : {
        width: 540,
        height: 960,
        x: 100,
        y: 50,
        fullscreen: false,
        frame: true,
        autoHideMenuBar: false,
        alwaysOnTop: true
      };

  const win = new BrowserWindow({
    ...windowOptions,
    backgroundColor: '#1a1a2e',
    minimizable: !isKiosk,
    maximizable: !isKiosk,
    closable: true,
    show: true,
    skipTaskbar: isKiosk,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    console.error(`Failed to load ${validatedURL} (${errorCode}): ${errorDescription}`);
  });

  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('Renderer process exited unexpectedly:', details);
  });

  if (isKiosk) {
    win.webContents.on('did-finish-load', () => {
      win.webContents.insertCSS('*, *::before, *::after { cursor: none !important; }').catch(() => {});
    });
  } else {
    win.webContents.openDevTools({ mode: 'detach' });
  }

  win.loadFile(path.join(RENDERER_DIR, 'index.html'));
  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  mainWindow = win;
  return win;
}

function loadURLWithTimeout(win, url, timeoutMs) {
  let timeoutId;
  const loadPromise = win.loadURL(url);
  // Prevent unhandled rejection if timeout fires and window.destroy() aborts loadURL
  loadPromise.catch(() => {});

  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(`Timed out loading album URL after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  return Promise.race([loadPromise, timeoutPromise]).finally(() => {
    clearTimeout(timeoutId);
  });
}

/**
 * Load all photos from a large shared Google Photos album (>300 items)
 * by scrolling the rendered page in a hidden BrowserWindow.
 */
async function scrapeAllAlbumPhotos(albumUrl, initialPhotos) {
  const scraperWindow = new BrowserWindow({
    width: 1280,
    height: 900,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  try {
    await loadURLWithTimeout(scraperWindow, albumUrl, SCRAPER_LOAD_TIMEOUT_MS);

    const collected = await scraperWindow.webContents.executeJavaScript(String.raw`
      (async () => {
        const pwGlobalRegex = new RegExp(${JSON.stringify(GOOGLE_PHOTOS_PW_PATTERN)}, 'g');
        const pwSingleRegex = new RegExp(${JSON.stringify(GOOGLE_PHOTOS_PW_PATTERN)});
        const seen = new Set();
        const extraMeta = {};
        const extraMediaKeys = {};

        const collect = () => {
          const htmlMatches = document.documentElement.innerHTML.match(pwGlobalRegex) || [];
          for (const u of htmlMatches) seen.add(u);
          for (const img of document.images) {
            const m = (img.src || '').match(pwSingleRegex);
            if (m) seen.add(m[0]);
          }
          for (const el of document.querySelectorAll('a[aria-label], a[href*="/photo/"]')) {
            const style = el.getAttribute('style') || '';
            const bgMatch = style.match(pwSingleRegex);
            const childImg = !bgMatch ? el.querySelector('img') : null;
            const childBg = !bgMatch && !childImg ? el.querySelector('[style*="googleusercontent.com/pw/"]') : null;
            const urlMatch = bgMatch
              || (childImg && (childImg.src || '').match(pwSingleRegex))
              || (childBg && (childBg.getAttribute('style') || '').match(pwSingleRegex));
            if (!urlMatch) continue;

            const label = el.getAttribute('aria-label') || '';
            const dateMatch = label.match(/([A-Z][a-z]{2,8}\s+\d{1,2},\s+\d{4})/);
            if (dateMatch && !extraMeta[urlMatch[0]]) {
              extraMeta[urlMatch[0]] = { date: dateMatch[1] };
            }
            const href = el.getAttribute('href') || '';
            const keyMatch = href.match(/\/photo\/([A-Za-z0-9_-]+)/);
            if (keyMatch && !extraMediaKeys[urlMatch[0]]) {
              extraMediaKeys[urlMatch[0]] = keyMatch[1];
            }
          }
        };

        const getScroller = () => {
          const candidates = [...document.querySelectorAll('*')].filter(el => {
            if (el.scrollHeight <= el.clientHeight + 100) return false;
            const oy = getComputedStyle(el).overflowY;
            return oy === 'auto' || oy === 'scroll' || oy === 'overlay';
          });
          candidates.sort((a, b) => b.scrollHeight - a.scrollHeight);
          return candidates[0] || document.scrollingElement || document.documentElement;
        };

        collect();
        let atBottomRounds = 0;
        const deadline = Date.now() + ${SCRAPER_SCROLL_DEADLINE_MS};

        while (Date.now() < deadline && atBottomRounds < 4) {
          const scroller = getScroller();
          const prevCount = seen.size;
          const prevTop = scroller.scrollTop;
          scroller.scrollTop = Math.min(scroller.scrollHeight, prevTop + scroller.clientHeight);
          await new Promise(r => setTimeout(r, 200));
          collect();
          const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 50;
          if (atBottom && seen.size === prevCount) {
            atBottomRounds++;
            await new Promise(r => setTimeout(r, 500));
          } else {
            atBottomRounds = 0;
          }
        }
        return { urls: Array.from(seen), extraMeta, extraMediaKeys };
      })();
    `);

    const normalizedExtraMeta = {};
    for (const [rawUrl, meta] of Object.entries((collected && collected.extraMeta) || {})) {
      const [normalizedUrl] = normalizePhotoUrls([rawUrl]);
      if (normalizedUrl && meta && meta.date) {
        normalizedExtraMeta[normalizedUrl] = { date: meta.date };
      }
    }

    const normalizedExtraKeys = {};
    for (const [rawUrl, mediaKey] of Object.entries((collected && collected.extraMediaKeys) || {})) {
      const [normalizedUrl] = normalizePhotoUrls([rawUrl]);
      if (normalizedUrl && typeof mediaKey === 'string' && mediaKey) {
        normalizedExtraKeys[normalizedUrl] = mediaKey;
      }
    }

    return {
      photos: normalizePhotoUrls([...initialPhotos, ...((collected && collected.urls) || [])]),
      extraMetadata: normalizedExtraMeta,
      extraMediaKeys: normalizedExtraKeys
    };
  } finally {
    if (!scraperWindow.isDestroyed()) {
      scraperWindow.destroy();
    }
  }
}

const PHOTO_BRIGHTNESS_TIMEOUT_MS = 8000;
const PHOTO_BRIGHTNESS_CACHE_LIMIT = 500;
const PHOTO_DETAILS_CACHE_LIMIT = 2000;
const ALLOWED_PHOTO_HOST_REGEX = /^([a-z0-9-]+\.)*googleusercontent\.com$/i;
const photoBrightnessCache = new Map();
const photoRpcLookup = new Map();
const photoDetailsCache = new Map();

function setBoundedMapEntry(map, key, value, limit) {
  if (map.size >= limit && !map.has(key)) {
    map.delete(map.keys().next().value);
  }
  map.set(key, value);
}

async function getPhotoDetails(imageUrl) {
  if (typeof imageUrl !== 'string' || !imageUrl.trim()) {
    return null;
  }
  const [normalizedUrl] = normalizePhotoUrls([imageUrl]);
  const key = normalizedUrl || imageUrl;
  if (photoDetailsCache.has(key)) {
    return photoDetailsCache.get(key);
  }
  const lookup = photoRpcLookup.get(key);
  if (!lookup || !lookup.mediaKey || !lookup.rpcContext) {
    return null;
  }
  const details = await fetchPhotoDetails(lookup.mediaKey, lookup.rpcContext);
  setBoundedMapEntry(photoDetailsCache, key, details, PHOTO_DETAILS_CACHE_LIMIT);
  return details;
}

async function getPhotoHeaderBrightness(imageUrl, viewportAspect) {
  const defaultResult = { clockBright: false, weatherBright: false };
  if (typeof imageUrl !== 'string' || !imageUrl.trim()) {
    return defaultResult;
  }

  const aspect = Number.isFinite(viewportAspect) && viewportAspect > 0
    ? viewportAspect
    : 9 / 16;
  const cacheKey = `${imageUrl}|${aspect.toFixed(2)}`;
  if (photoBrightnessCache.has(cacheKey)) {
    return photoBrightnessCache.get(cacheKey);
  }

  try {
    let img = null;
    if (/^https?:\/\//i.test(imageUrl)) {
      const parsed = new URL(imageUrl);
      if (parsed.protocol !== 'https:' || !ALLOWED_PHOTO_HOST_REGEX.test(parsed.hostname)) {
        return defaultResult;
      }

      const sampleUrl = toThumbnailPhotoUrl(imageUrl, 128);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), PHOTO_BRIGHTNESS_TIMEOUT_MS);
      try {
        const res = await fetch(sampleUrl, { signal: controller.signal });
        if (!res.ok) return defaultResult;
        const buf = Buffer.from(await res.arrayBuffer());
        img = nativeImage.createFromBuffer(buf);
      } finally {
        clearTimeout(timeoutId);
      }
    } else {
      const resolved = path.resolve(RENDERER_DIR, imageUrl);
      const rel = path.relative(ASSETS_DIR, resolved);
      if (rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(resolved)) {
        return defaultResult;
      }
      img = nativeImage.createFromPath(resolved);
    }

    if (!img || img.isEmpty()) {
      return defaultResult;
    }

    const origSize = img.getSize();
    const targetWidth = Math.min(64, Math.max(1, origSize.width));
    const resized = origSize.width > targetWidth
      ? img.resize({ width: targetWidth, quality: 'good' })
      : img;
    const size = resized.getSize();
    const result = analyzeHeaderBrightness(resized.toBitmap(), size.width, size.height, {
      viewportAspect: aspect
    });

    setBoundedMapEntry(photoBrightnessCache, cacheKey, result, PHOTO_BRIGHTNESS_CACHE_LIMIT);
    return result;
  } catch (err) {
    console.warn('Could not analyze photo header brightness:', err.message);
    return defaultResult;
  }
}

async function loadFullPhotosAlbum(albumUrl) {
  const result = await fetchGooglePhotosAlbum(albumUrl);
  let mediaKeys = result.mediaKeys || {};
  if (result.configured && result.hasMore && result.finalUrl) {
    try {
      const scraped = await scrapeAllAlbumPhotos(result.finalUrl, result.photos);
      result.photos = scraped.photos;
      result.metadata = {
        ...scraped.extraMetadata,
        ...(result.metadata || {})
      };
      mediaKeys = {
        ...scraped.extraMediaKeys,
        ...mediaKeys
      };
    } catch (err) {
      console.warn('Could not paginate full Google Photos album, using initial batch:', err.message);
    }
  }
  if (result.rpcContext && result.rpcContext.bl) {
    for (const [url, mediaKey] of Object.entries(mediaKeys)) {
      setBoundedMapEntry(photoRpcLookup, url, { mediaKey, rpcContext: result.rpcContext }, PHOTO_DETAILS_CACHE_LIMIT);
    }
  }
  // Keep internal RPC credentials/keys strictly in the main process
  delete result.mediaKeys;
  delete result.rpcContext;
  return result;
}

app.whenReady().then(() => {
  if (isKiosk) {
    powerSaveBlockerId = powerSaveBlocker.start('prevent-display-sleep');
  }

  ipcMain.handle('calendar:get-events', (_event, timeZone) => {
    return loadCalendarEvents(path.join(PROJECT_ROOT, 'calendars'), timeZone);
  });
  ipcMain.handle('weather:get-alerts', () => {
    return fetchWeatherAlerts(process.env.LATITUDE, process.env.LONGITUDE);
  });
  ipcMain.handle('photos:get-album', () => {
    return loadFullPhotosAlbum(process.env.GOOGLE_PHOTOS_ALBUM_URL);
  });
  ipcMain.handle('photos:get-night-gallery', () => {
    return loadFullPhotosAlbum(process.env.NIGHT_GALLERY_ALBUM_URL);
  });
  ipcMain.handle('photos:get-header-brightness', (_event, imageUrl, viewportAspect) => {
    return getPhotoHeaderBrightness(imageUrl, viewportAspect);
  });
  ipcMain.handle('photos:get-details', (_event, imageUrl) => {
    return getPhotoDetails(imageUrl);
  });

  createWindow();
});

app.on('will-quit', () => {
  if (powerSaveBlockerId !== null && powerSaveBlocker.isStarted(powerSaveBlockerId)) {
    powerSaveBlocker.stop(powerSaveBlockerId);
    powerSaveBlockerId = null;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (!mainWindow) {
    createWindow();
  }
});
