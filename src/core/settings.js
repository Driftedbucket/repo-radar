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
    remind: value.remind !== false,
  };
}

// Settings in userData/settings.json: { roots, staleDays, ignore, remind }. See docs/CONTRACT.md.
// remind: a daily notification about unpushed work, switched from the tray menu.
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
  const get = () => ({ ...current, roots: [...current.roots], ignore: [...current.ignore] });

  // Written beside the real file and renamed over it, so a crash mid-write never leaves half a file.
  function save(next) {
    fsys.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fsys.writeFileSync(temp, JSON.stringify(next, null, 2) + '\n');
    fsys.renameSync(temp, file);
    current = next;
    return get();
  }

  const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

  return {
    get,
    addRoot(folder) {
      if (typeof folder !== 'string' || !path.isAbsolute(folder)) throw new Error('A root must be an absolute path.');
      const root = path.resolve(folder);
      if (current.roots.some((r) => same(r, root))) return get();
      return save({ ...current, roots: [...current.roots, root] });
    },
    removeRoot(folder) {
      if (typeof folder !== 'string') throw new Error('A root must be a path.');
      const root = path.resolve(folder);
      return save({ ...current, roots: current.roots.filter((r) => !same(r, root)) });
    },
    setStaleDays(days) {
      const n = Number(days);
      if (!validDays(n)) throw new Error('Stale days must be a whole number from 1 to 365.');
      return save({ ...current, staleDays: n });
    },
    setRemind(on) {
      return save({ ...current, remind: Boolean(on) });
    },
  };
}

module.exports = { createSettings, usualRoots, STALE_DAYS };
