const fs = require('fs');
const os = require('os');
const path = require('path');

// Makes a folder tree in a fresh temp folder. Names ending in / are folders, `.git` alone is a
// folder and `.git=file` is a .git file, as in a worktree.
function makeTree(paths, prefix = 'repo-radar-') {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  for (const p of paths) {
    const full = path.join(base, p.replace(/=file$/, ''));
    if (p.endsWith('=file')) {
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, 'gitdir: elsewhere\n');
    } else fs.mkdirSync(full, { recursive: true });
  }
  return base;
}

const removeTree = (base) => fs.rmSync(base, { recursive: true, force: true });

module.exports = { makeTree, removeTree };
