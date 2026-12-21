const fs = require('fs');
const os = require('os');
const path = require('path');

// The usual places people keep code. Only the ones that exist on this machine become roots.
const USUAL_FOLDERS = [['source', 'repos'], ['code'], ['projects'], ['dev'], ['Documents'], ['OneDrive', 'Documents']];
const STALE_DAYS = 30;

function usualRoots(home, exists = fs.existsSync) {
  return USUAL_FOLDERS.map((parts) => path.join(home, ...parts)).filter((p) => exists(p));
}

const validDays = (n) => Number.isInteger(n) && n >= 1 && n <= 365;

// Unknown or broken values fall back one by one, so a hand edit gone wrong loses only that value.
function normalise(raw, defaults) {
  const value = raw && typeof raw === 'object' ? raw : {};
  return {
    roots: Array.isArray(value.roots)
      ? value.roots.filter((p) => typeof p === 'string' && path.isAbsolute(p)).map((p) => path.resolve(p))
      : defaults.roots(),
    staleDays: validDays(value.staleDays) ? value.staleDays : STALE_DAYS,
    ignore: Array.isArray(value.ignore) ? value.ignore.filter((p) => typeof p === 'string' && p.trim()) : [],
  };
}

// Settings in userData/settings.json: { roots, staleDays, ignore }. See docs/CONTRACT.md.
function createSettings({ file, home = os.homedir(), defaultRoots, fsys = fs } = {}) {
  const defaults = { roots: defaultRoots ? () => [...defaultRoots] : () => usualRoots(home, fsys.existsSync) };

  function load() {
    let text;
    try {
      text = fsys.readFileSync(file, 'utf8');
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('repo-radar: could not read settings:', err.message);
      return normalise(null, defaults);
    }
    try {
      return normalise(JSON.parse(text), defaults);
    } catch (err) {
      // Keep the broken file next to the new one, in case it held roots worth copying back.
      console.error('repo-radar: settings file is broken, starting from defaults:', err.message);
      try { fsys.renameSync(file, `${file}.broken`); } catch { /* best effort */ }
      return normalise(null, defaults);
    }
  }

  let current = load();

  return {
    get: () => ({ ...current, roots: [...current.roots], ignore: [...current.ignore] }),
  };
}

module.exports = { createSettings, usualRoots, STALE_DAYS };
