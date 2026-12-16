const fs = require('fs');
const path = require('path');

// Load .env variables if present
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  const env = fs.readFileSync(envPath, 'utf8').split('\n');
  env.forEach(line => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex > 0) {
      const key = trimmed.slice(0, eqIndex).trim();
      const value = trimmed.slice(eqIndex + 1).trim();
      if (key && value) process.env[key] = value;
    }
  });
}

const { app, BrowserWindow, ipcMain } = require('electron');
const { loadCalendarEvents } = require('./calendar');
const { fetchGooglePhotosAlbum, normalizePhotoUrls } = require('./photos');

const isDevFlag = process.argv.includes('--dev') || process.env.DEV === 'true';
const isKiosk = !isDevFlag && (app.isPackaged || process.argv.includes('--kiosk') || process.env.KIOSK === 'true');

let windows = [];

function createWindow() {
  const window = new BrowserWindow({
    ...(isKiosk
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
        }),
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

  if (!isKiosk) {
    window.webContents.openDevTools({ mode: 'detach' });
  }
  window.loadFile(path.join(__dirname, 'index.html'));
  window.on('closed', () => {
    windows = windows.filter(w => w !== window);
  });
  windows.push(window);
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
    await scraperWindow.loadURL(albumUrl);

    const collected = await scraperWindow.webContents.executeJavaScript(`
      (async () => {
        const seen = new Set();
        const collect = () => {
          const htmlMatches = document.documentElement.innerHTML.match(/https:\\/\\/lh3\\.googleusercontent\\.com\\/pw\\/[A-Za-z0-9_-]+/g) || [];
          for (const u of htmlMatches) seen.add(u);
          for (const img of document.images) {
            const m = (img.src || '').match(/https:\\/\\/lh3\\.googleusercontent\\.com\\/pw\\/[A-Za-z0-9_-]+/);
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
        const deadline = Date.now() + 60000;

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

    const merged = Array.from(new Set([
      ...initialPhotos,
      ...normalizePhotoUrls(collected)
    ]));
    return merged;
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

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (windows.length === 0) {
    createWindow();
  }
});