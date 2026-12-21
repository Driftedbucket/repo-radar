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
  const names = new Set([...IGNORED, ...ignore.filter((i) => !/[\\/]/.test(i))].map(key));
  const paths = new Set(ignore.filter((i) => /[\\/]/.test(i)).map((i) => key(path.resolve(i))));
  const homeKey = home ? key(path.resolve(home)) : null;
  const skip = (name, full) => name.startsWith('.') || names.has(key(name)) || paths.has(key(full));
  const found = new Set();

  async function walk(dir, depth) {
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
    const subdirs = entries.filter((e) => e.isDirectory() && !skip(e.name, path.join(dir, e.name)));
    await Promise.all(subdirs.map((e) => walk(path.join(dir, e.name), depth + 1)));
  }

  await Promise.all(roots.map((root) => walk(path.resolve(root), 0)));
  return [...found].sort();
}

module.exports = { findRepos, IGNORED };
