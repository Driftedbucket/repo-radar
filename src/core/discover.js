const fsp = require('fs/promises');
const os = require('os');
const path = require('path');

const IGNORED = ['node_modules', 'vendor', '.venv', 'venv', 'dist', 'build', 'target'];

// Finds git repos under the roots. Only readdir is used, never a file read: in a OneDrive folder
// reading a file can download it.
// `ignore` holds folder names, or absolute paths to skip one folder only.
async function findRepos(roots, { maxDepth = 4, ignore = [], home = os.homedir(), platform = process.platform, fs = fsp } = {}) {
  // Windows and macOS folders are case-insensitive.
  const key = platform === 'linux' ? (p) => p : (p) => p.toLowerCase();
  // The walk compares real paths, so home and ignored paths must be real too: on Windows a path
  // can arrive in its short 8.3 form (C:\Users\RUNNER~1) or through a junction.
  const real = async (p) => fs.realpath(path.resolve(p)).catch(() => path.resolve(p));
  const names = new Set([...IGNORED, ...ignore.filter((i) => !/[\\/]/.test(i))].map(key));
  const paths = new Set(await Promise.all(ignore.filter((i) => /[\\/]/.test(i)).map(async (i) => key(await real(i)))));
  const realHome = home ? await real(home) : null;
  const homeKey = realHome ? key(realHome) : null;
  // Tools keep caches and synced settings as repos in here; none of them is the user's work.
  if (realHome) for (const name of ['AppData', 'Library']) paths.add(key(path.join(realHome, name)));
  const skip = (name, full) => name.startsWith('.') || names.has(key(name)) || paths.has(key(full));
  const found = new Set();
  // Folders already walked, by real path, with the depth they were reached at. Links and
  // junctions are followed, so a loop or two overlapping roots would otherwise walk forever or twice.
  const reached = new Map();

  async function walk(dir, depth) {
    const seen = reached.get(key(dir));
    if (seen !== undefined && seen <= depth) return;
    reached.set(key(dir), depth);
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return; // unreadable or gone: nothing to find there
    }
    // .git is a folder in a normal repo and a file in a linked worktree or submodule. The home
    // folder is never a repo, even with a .git, as it would swallow everything under it.
    if (entries.some((e) => e.name === '.git') && key(dir) !== homeKey) {
      found.add(dir);
      return;
    }
    if (depth >= maxDepth) return;
    const subdirs = entries.filter((e) => (e.isDirectory() || e.isSymbolicLink()) && !skip(e.name, path.join(dir, e.name)));
    await Promise.all(subdirs.map(async (e) => {
      const child = e.isSymbolicLink() ? await realDir(path.join(dir, e.name)) : path.join(dir, e.name);
      if (child) await walk(child, depth + 1);
    }));
  }

  // The real folder behind a path, or null when it is gone, unreadable or not a folder.
  async function realDir(p) {
    try {
      const real = await fs.realpath(p);
      return (await fs.stat(real)).isDirectory() ? real : null;
    } catch {
      return null;
    }
  }

  const realRoots = await Promise.all(roots.map((root) => realDir(path.resolve(root))));
  await Promise.all(realRoots.filter(Boolean).map((root) => walk(root, 0)));
  return [...found].sort();
}

module.exports = { findRepos, IGNORED };
