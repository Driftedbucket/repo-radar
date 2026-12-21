const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Builds real repos for tests, cut off from the machine's own git config.
const emptyConfig = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'repo-radar-cfg-')), 'gitconfig');
fs.writeFileSync(emptyConfig, '');

const IDENTITY = [
  '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'init.defaultBranch=main',
  '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', '-c', 'protocol.file.allow=always',
];

// `date` is a Date or ms, for commits made in the past.
function git(cwd, args, { date } = {}) {
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: emptyConfig };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  if (date != null) {
    const stamp = `${Math.floor(new Date(date).getTime() / 1000)} +0000`;
    env.GIT_AUTHOR_DATE = stamp;
    env.GIT_COMMITTER_DATE = stamp;
  }
  return execFileSync('git', [...IDENTITY, ...args], { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function tempDir(prefix = 'repo-radar-') {
  return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

function write(dir, file, text = 'x\n') {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
}

function commit(dir, message = 'work', opts) {
  write(dir, `${message.replace(/\W+/g, '-')}-${Math.random().toString(36).slice(2)}.txt`, message);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', message], opts);
}

// A bare "remote" and a clone of it with one pushed commit on main.
function withRemote(base, name = 'shop') {
  const remote = path.join(base, `${name}-remote.git`);
  git(base, ['init', '-q', '--bare', remote]);
  const dir = path.join(base, name);
  git(base, ['clone', '-q', remote, dir]);
  commit(dir, 'first');
  git(dir, ['push', '-q', '-u', 'origin', 'main']);
  return { remote, dir };
}

module.exports = { git, tempDir, write, commit, withRemote };
