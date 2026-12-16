const { app, BrowserWindow } = require('electron');
const path = require('path');

let windows = [];

function createWindow() {
  const window = new BrowserWindow({
    width: 540,     // Portrait mode (narrower than tall)
    height: 960,    // Portrait mode (taller than wide)
    x: 100,
    y: 50,
    fullscreen: false,
    frame: true,
    backgroundColor: '#1a1a2e',
    minimizable: true,
    maximizable: true,
    closable: true,
    show: true,      // Show window immediately
    autoHideMenuBar: false,  // Show menu bar for debugging
    skipTaskbar: false,     // Don't hide from taskbar
    alwaysOnTop: true,      // Keep on top so you can see it
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  // Open DevTools automatically for debugging - click to see console
  window.webContents.openDevTools({ mode: 'detach' });

  // Load the index.html from the current directory
  window.loadFile(path.join(__dirname, 'index.html'));

  windows.push(window);
}

// Wait for Electron to be ready
app.whenReady().then(() => {
  createWindow();
});

// Quit when all windows are closed (except on macOS)
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// Reopen on next launch on macOS
app.on('activate', () => {
  if (windows.length === 0) {
    createWindow();
  }
});
