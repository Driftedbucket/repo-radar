const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, shell, Tray } = require('electron');
const { createMonitor } = require('../core/monitor');
const { createSettings } = require('../core/settings');
const { createActions } = require('../core/actions');
const { trayTemplate, tooltip } = require('./tray-menu');
const { createOpeners } = require('./open');
const { createReminder } = require('./reminder');

const ROOT = path.join(__dirname, '..', '..');
const ICON = path.join(ROOT, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const APP_ID = 'com.reporadar.app'; // must match build.appId
const DEMO = process.argv.includes('--demo');
const SHOT = process.argv.find((a) => a.startsWith('--screenshot='));
const VISIBLE_MS = 60_000;
const TRAY_MS = 5 * 60_000;
const FOCUS_MS = 30_000; // coming back to the window rescans, unless it just did
const NETWORK_TIMEOUT_MS = 120_000; // fetch and push may wait on a credential prompt

let win = null;
let tray = null;
let monitor = null;
let settings = null;
let actions = null;
let openers = null;
let reminder = null;
let placement = null;
let quitting = false;

function send(channel, data) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
}

const state = () => ({ ...monitor.latest(), demo: DEMO, platform: process.platform, home: os.homedir() });

// The scanner is Core's. Missing modules mean a broken build, and saying so beats an empty list.
function loadCore() {
  try {
    return {
      findRepos: require('../core/discover').findRepos,
      inspectRepo: require('../core/inspect').inspectRepo,
      summarise: require('../core/classify').summarise,
      createGit: require('../core/git').createGit,
    };
  } catch (err) {
    if (err.code !== 'MODULE_NOT_FOUND') throw err;
    return { missing: err.message.split('\n')[0] };
  }
}

const onUpdate = () => {
  const latest = state();
  send('state', latest);
  updateTray();
  if (reminder) reminder.check(latest);
};

// The time of the last nudge lives beside the settings, so a restart does not nudge again.
function createDailyReminder(dir) {
  const file = path.join(dir, 'reminded.json');
  return createReminder({
    enabled: () => settings.get().remind && Notification.isSupported(),
    lastAt: () => {
      try { return JSON.parse(fs.readFileSync(file, 'utf8')).at || null; } catch { return null; }
    },
    saveLast: (at) => {
      try { fs.writeFileSync(file, JSON.stringify({ at })); } catch (err) { console.error('repo-radar:', err.message); }
    },
    show: ({ title, body }) => {
      const note = new Notification({ title, body, icon: ICON, silent: true });
      note.on('click', showWindow);
      note.show();
    },
  });
}

const DEMO_TICK_MS = 7000;

// A pretend machine: inspected slowly enough to watch the repos arrive, and something changes
// every few seconds so the radar has news to show.
function createDemo() {
  const world = require('../core/demo').createDemoWorld();
  setInterval(() => { world.tick(); monitor.rescan(); }, DEMO_TICK_MS).unref();
  const core = loadCore();
  const demoRoot = process.platform === 'win32' ? 'C:\\Users\\you\\code' : '/home/you/code';
  const dir = path.join(os.tmpdir(), 'repo-radar-demo');
  fs.rmSync(dir, { recursive: true, force: true });
  settings = createSettings({ file: path.join(dir, 'settings.json'), defaultRoots: [demoRoot] });
  monitor = createMonitor({
    discover: async () => world.repos().map((r) => r.root),
    inspect: async (root) => {
      await new Promise((r) => setTimeout(r, 120));
      return world.repos().find((r) => r.root === root);
    },
    summarise: core.summarise || (() => null),
    getSettings: settings.get,
    onUpdate,
    intervalMs: VISIBLE_MS,
  });
  const pretend = (verb) => async (id) => (monitor.find(id)
    ? { ok: true, message: `Demo mode: nothing was ${verb}.` }
    : { ok: false, message: 'That repo is no longer in the list.' });
  actions = { fetch: pretend('fetched'), push: pretend('pushed'), deleteBranch: pretend('deleted') };
  openers = { openFolder: pretend('opened'), openEditor: pretend('opened'), openTerminal: pretend('opened') };
  return true;
}

function createReal() {
  const core = loadCore();
  if (core.missing) {
    console.error('repo-radar: scanner missing:', core.missing);
    dialog.showErrorBox('repo-radar', `This build is missing its scanner, so it cannot look at your repos.\n\n${core.missing}\n\nTry repo-radar --demo.`);
    return false;
  }
  settings = createSettings({ file: path.join(app.getPath('userData'), 'settings.json') });
  const git = core.createGit({});
  monitor = createMonitor({
    discover: (roots, options) => core.findRepos(roots, options),
    inspect: (root, { staleDays }) => core.inspectRepo(root, { git, staleDays }),
    summarise: core.summarise,
    getSettings: settings.get,
    onUpdate,
    intervalMs: VISIBLE_MS,
  });
  actions = createActions({ find: monitor.find, refresh: monitor.rescanOne, git: core.createGit({ timeoutMs: NETWORK_TIMEOUT_MS }) });
  openers = createOpeners({ openPath: shell.openPath });
  reminder = createDailyReminder(app.getPath('userData'));
  return true;
}

// The window names repos by id; only roots from our own list ever reach the openers.
function withRepo(id, work) {
  const repo = monitor.find(String(id));
  if (!repo) return { ok: false, message: 'That repo is no longer in the list.' };
  return work(repo.root);
}

function changeSettings(change) {
  change();
  monitor.rescan();
  return settings.get();
}

// Only our own window's page may ask for anything. It can navigate nowhere else, so this is a
// second lock: should some other page or frame ever load, it gets no answers.
function fromOurWindow(event) {
  return Boolean(win && !win.isDestroyed() && event.sender === win.webContents
    && event.senderFrame && event.senderFrame === win.webContents.mainFrame
    && event.senderFrame.url.startsWith('file:'));
}

function handle(channel, listener) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!fromOurWindow(event)) throw new Error('repo-radar answers only its own window.');
    return listener(event, ...args);
  });
}

function registerIpc() {
  handle('state:get', state);
  handle('scan:all', async () => { await monitor.rescan(); });
  handle('scan:one', async (_e, id) => { await monitor.rescanOne(String(id)); });
  handle('repo:folder', (_e, id) => (DEMO ? openers.openFolder(id) : withRepo(id, openers.openFolder)));
  handle('repo:editor', (_e, id) => (DEMO ? openers.openEditor(id) : withRepo(id, openers.openEditor)));
  handle('repo:terminal', (_e, id) => (DEMO ? openers.openTerminal(id) : withRepo(id, openers.openTerminal)));
  handle('repo:fetch', (_e, id) => actions.fetch(String(id)));
  handle('repo:push', (_e, id) => actions.push(String(id)));
  handle('repo:deleteBranch', (_e, id, branch) => actions.deleteBranch(String(id), String(branch)));
  handle('settings:addRoot', async () => {
    const picked = await dialog.showOpenDialog(win, { title: 'Add a folder to scan', properties: ['openDirectory'] });
    if (picked.canceled || !picked.filePaths.length) return settings.get();
    return changeSettings(() => settings.addRoot(picked.filePaths[0]));
  });
  handle('settings:removeRoot', (_e, folder) => changeSettings(() => settings.removeRoot(String(folder))));
  handle('settings:staleDays', (_e, days) => changeSettings(() => settings.setStaleDays(days)));
}

function updateTray() {
  if (!tray) return;
  const latest = monitor.latest();
  tray.setToolTip(tooltip(latest));
  tray.setContextMenu(Menu.buildFromTemplate(trayTemplate(latest, {
    show: showWindow,
    openFolder: (id) => (DEMO ? null : withRepo(id, openers.openFolder)),
    rescan: () => monitor.rescan(),
    setRemind: (on) => {
      settings.setRemind(on);
      onUpdate();
    },
    quit: () => app.quit(),
  })));
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(ROOT, 'assets', 'tray.png')));
  tray.on('click', showWindow);
  updateTray();
}

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1100,
    height: 780,
    ...placement,
    minWidth: 720,
    minHeight: 520,
    title: 'repo-radar',
    backgroundColor: '#06130f',
    icon: ICON,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.removeMenu();
  win.loadFile(path.join(ROOT, 'src', 'renderer', 'index.html')).catch((err) => console.error('repo-radar: window did not load:', err.message));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  const looking = () => monitor.setInterval(VISIBLE_MS);
  const away = () => monitor.setInterval(TRAY_MS);
  win.on('show', looking);
  win.on('restore', looking);
  win.on('focus', () => {
    looking();
    monitor.wake(FOCUS_MS);
  });
  win.on('hide', away);
  win.on('minimize', away);
  // Closing frees the window and its renderer. The tray icon stays, and scans slow down.
  win.on('close', () => { placement = win.getNormalBounds(); });
  win.on('closed', () => {
    win = null;
    if (!quitting) away();
  });
  looking();

  if (SHOT) scheduleScreenshot(path.resolve(SHOT.slice('--screenshot='.length)));
}

// Dev aid for README images and smoke tests: captures the window after a while, then quits.
// REPO_RADAR_SCRIPT runs in the page first, to bring the window into the wanted state.
function scheduleScreenshot(file) {
  const delay = Number(process.env.REPO_RADAR_SHOT_DELAY) || 6000;
  win.webContents.on('console-message', (event) => console.log('window:', event.message));
  if (process.env.REPO_RADAR_SCRIPT) {
    setTimeout(() => win.webContents.executeJavaScript(process.env.REPO_RADAR_SCRIPT).catch(console.error), delay / 2);
  }
  setTimeout(async () => {
    fs.writeFileSync(file, (await win.webContents.capturePage()).toPNG());
    app.quit();
  }, delay);
}

if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

// Windows stops painting covered windows, and a capture would then wait forever.
if (SHOT) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();
app.on('second-instance', () => { if (monitor) showWindow(); });

app.whenReady().then(() => {
  if (!primary) return;
  if (!(DEMO ? createDemo() : createReal())) {
    app.exit(1);
    return;
  }
  registerIpc();
  createWindow();
  createTray();
  monitor.start();
});
app.on('activate', () => { if (monitor) showWindow(); });
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => { if (monitor) monitor.stop(); });
app.on('window-all-closed', () => { if (quitting || !tray) app.quit(); });
