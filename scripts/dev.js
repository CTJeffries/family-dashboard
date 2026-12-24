const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const WATCH_EXTENSIONS = new Set(['.js', '.html', '.css']);
const WATCH_FILENAMES = new Set(['.env']);
const IGNORED_DIRS = new Set(['node_modules', 'dist', '.git', 'test', 'scripts']);
const IGNORED_FILES = new Set(['dev.js']);
const DEBOUNCE_MS = 200;

function shouldWatch(filename) {
  if (!filename || typeof filename !== 'string') return false;
  const parts = filename.split(/[\\/]/);
  if (parts.some(part => IGNORED_DIRS.has(part))) return false;
  const base = parts[parts.length - 1];
  if (!base || IGNORED_FILES.has(base)) return false;
  if (WATCH_FILENAMES.has(base)) return true;
  return WATCH_EXTENSIONS.has(path.extname(base).toLowerCase());
}

function main() {
  const electronPath = require('electron');
  let child = null;
  let restartTimer = null;
  let isShuttingDown = false;
  let isRestarting = false;

  function startElectron() {
    if (isShuttingDown) return;
    const args = ['.', '--dev', ...process.argv.slice(2)];
    child = spawn(electronPath, args, {
      cwd: ROOT_DIR,
      stdio: 'inherit'
    });

    child.on('exit', (code, signal) => {
      child = null;
      if (isShuttingDown) {
        process.exit(code ?? 0);
      }
      if (isRestarting) {
        isRestarting = false;
        startElectron();
      } else if (code === 0 || signal === 'SIGINT') {
        // User closed the app window manually
        process.exit(0);
      }
    });
  }

  function restartElectron(changedFile) {
    if (isShuttingDown) return;
    console.log(`\n[dev] Change detected (${changedFile}), restarting…`);
    if (!child) {
      startElectron();
      return;
    }
    isRestarting = true;
    child.kill('SIGTERM');
  }

  function scheduleRestart(filename) {
    clearTimeout(restartTimer);
    restartTimer = setTimeout(() => restartElectron(filename), DEBOUNCE_MS);
  }

  const watcher = fs.watch(ROOT_DIR, { recursive: true }, (_eventType, filename) => {
    if (shouldWatch(filename)) {
      scheduleRestart(filename);
    }
  });

  function shutdown() {
    if (isShuttingDown) return;
    isShuttingDown = true;
    clearTimeout(restartTimer);
    watcher.close();
    if (child) {
      child.kill('SIGTERM');
    } else {
      process.exit(0);
    }
  }

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  console.log('[dev] Watching for changes in .js, .html, .css, and .env…');
  startElectron();
}

if (require.main === module) {
  main();
}

module.exports = {
  shouldWatch
};
