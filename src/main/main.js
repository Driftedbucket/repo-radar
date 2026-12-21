// Scaffold: serves demo state so the window can be built before the scanner exists.
// Platform replaces this with the real app (monitor, tray, actions).
const path = require('path');
const { app, BrowserWindow, ipcMain } = require('electron');

const ROOT = path.join(__dirname, '..', '..');

function demoState() {
  const { demoRepos } = require('../core/demo');
  const repos = demoRepos(Date.now());
  return { repos, summary: null, scanning: false, progress: null, lastScan: Date.now(),
    settings: { roots: ['~/code'], staleDays: 30, ignore: [] }, demo: true, platform: process.platform };
}

app.whenReady().then(() => {
  ipcMain.handle('state:get', demoState);
  const win = new BrowserWindow({
    width: 1100, height: 780, minWidth: 720, minHeight: 520, title: 'repo-radar',
    backgroundColor: '#06130f',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  win.removeMenu();
  win.loadFile(path.join(ROOT, 'src', 'renderer', 'index.html'));
});
app.on('window-all-closed', () => app.quit());
