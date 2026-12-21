const fsp = require('fs/promises');
const path = require('path');

// Finds git repos under the roots. Only readdir is used, never a file read: in a OneDrive folder
// reading a file can download it.
async function findRepos(roots, { maxDepth = 4, fs = fsp } = {}) {
  const found = new Set();

  async function walk(dir, depth) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return; // unreadable or gone: nothing to find there
    }
    // .git is a folder in a normal repo and a file in a linked worktree or submodule.
    if (entries.some((e) => e.name === '.git')) {
      found.add(dir);
      return;
    }
    if (depth >= maxDepth) return;
    const subdirs = entries.filter((e) => e.isDirectory());
    await Promise.all(subdirs.map((e) => walk(path.join(dir, e.name), depth + 1)));
  }

  await Promise.all(roots.map((root) => walk(path.resolve(root), 0)));
  return [...found].sort();
}

module.exports = { findRepos };
