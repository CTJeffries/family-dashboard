const fs = require('fs');
const path = require('path');

/**
 * Load key=value pairs from a .env file into process.env without
 * overwriting variables already provided by the parent environment.
 */
function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;

  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;

    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (key && value && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(path.join(__dirname, '.env'));

const { app, BrowserWindow, ipcMain, powerSaveBlocker } = require('electron');
const { loadCalendarEvents } = require('./calendar');
const {
  GOOGLE_PHOTOS_PW_PATTERN,
  fetchGooglePhotosAlbum,
  normalizePhotoUrls
} = require('./photos');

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
      preload: path.join(__dirname, 'preload.js'),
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

  if (!isKiosk) {
    win.webContents.openDevTools({ mode: 'detach' });
  }

  win.loadFile(path.join(__dirname, 'index.html'));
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
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(`Timed out loading album URL after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  return Promise.race([win.loadURL(url), timeoutPromise]).finally(() => {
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

    const collected = await scraperWindow.webContents.executeJavaScript(`
      (async () => {
        const pwGlobalRegex = new RegExp(${JSON.stringify(GOOGLE_PHOTOS_PW_PATTERN)}, 'g');
        const pwSingleRegex = new RegExp(${JSON.stringify(GOOGLE_PHOTOS_PW_PATTERN)});
        const seen = new Set();

        const collect = () => {
          const htmlMatches = document.documentElement.innerHTML.match(pwGlobalRegex) || [];
          for (const u of htmlMatches) seen.add(u);
          for (const img of document.images) {
            const m = (img.src || '').match(pwSingleRegex);
            if (m) seen.add(m[0]);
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
        return Array.from(seen);
      })();
    `);

    return normalizePhotoUrls([...initialPhotos, ...collected]);
  } finally {
    if (!scraperWindow.isDestroyed()) {
      scraperWindow.destroy();
    }
  }
}

async function loadFullPhotosAlbum(albumUrl) {
  const result = await fetchGooglePhotosAlbum(albumUrl);
  if (result.configured && result.hasMore && result.finalUrl) {
    try {
      result.photos = await scrapeAllAlbumPhotos(result.finalUrl, result.photos);
    } catch (err) {
      console.warn('Could not paginate full Google Photos album, using initial batch:', err.message);
    }
  }
  return result;
}

app.whenReady().then(() => {
  if (isKiosk) {
    powerSaveBlockerId = powerSaveBlocker.start('prevent-display-sleep');
  }

  ipcMain.handle('calendar:get-events', () => {
    return loadCalendarEvents(path.join(__dirname, 'calendars'));
  });
  ipcMain.handle('photos:get-album', () => {
    return loadFullPhotosAlbum(process.env.GOOGLE_PHOTOS_ALBUM_URL);
  });
  ipcMain.handle('photos:get-night-gallery', () => {
    return loadFullPhotosAlbum(process.env.NIGHT_GALLERY_ALBUM_URL);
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
