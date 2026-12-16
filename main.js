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

const { app, BrowserWindow } = require('electron');

let windows = [];

function createWindow() {
  const window = new BrowserWindow({
    width: 540,
    height: 960,
    x: 100,
    y: 50,
    fullscreen: false,
    frame: true,
    backgroundColor: '#1a1a2e',
    minimizable: true,
    maximizable: true,
    closable: true,
    show: true,
    autoHideMenuBar: false,
    skipTaskbar: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  window.webContents.openDevTools({ mode: 'detach' });
  window.loadFile(path.join(__dirname, 'index.html'));
  window.on('closed', () => {
    windows = windows.filter(w => w !== window);
  });
  windows.push(window);
}

app.whenReady().then(() => {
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