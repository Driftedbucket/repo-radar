const path = require('path');
const childProcess = require('child_process');

// Read-only by construction: a scan must never take a lock, prompt for a password, or run code a
// repo's own config names. core.fsmonitor in particular is a command that `git status` would run.
// protocol.ext.allow: a repo's config can allow the ext:: transport, whose URL is a command for Fetch
// to run; nobody needs it here.
const SAFE_CONFIG = [
  '-c', 'core.quotepath=off', '-c', 'core.fsmonitor=false', '-c', 'color.ui=false', '-c', 'protocol.ext.allow=never',
];

// Variables that would point git at some other repo than the folder it is run in.
const INHERITED = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_COMMON_DIR', 'GIT_NAMESPACE'];

function gitEnv(cwd, base = process.env) {
  const env = { ...base };
  for (const name of INHERITED) delete env[name];
  return {
    ...env,
    GIT_OPTIONAL_LOCKS: '0',
    GIT_TERMINAL_PROMPT: '0',
    LC_ALL: 'C',
    // A folder whose .git is broken must not borrow the repo it sits in (the home folder is one).
    GIT_CEILING_DIRECTORIES: path.dirname(path.resolve(cwd)),
  };
}

// A user and password or token in a URL, as in https://me:ghp_x@github.com/me/shop. Recent git
// leaves them out of its messages, but older git, ssh and credential helpers do not all.
function redact(text) {
  return String(text).replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/'"]*@/gi, '$1');
}

// Turns git's failures into short sentences for the window.
function explain(err, stderr) {
  if (err.code === 'ENOENT') return 'git is not installed';
  if (err.killed || err.signal) return 'git took too long';
  const text = redact(stderr || err.message || '');
  if (/dubious ownership/i.test(text)) return 'git refuses this folder: it belongs to another user (safe.directory)';
  // Newer git says the second for a .git file that points nowhere.
  if (/not a git repository|gitfile does not point to a valid repository/i.test(text)) return 'not a git repository';
  const line = text.split(/\r?\n/).find((l) => /^(fatal|error):/.test(l)) || text.split(/\r?\n/).find(Boolean) || 'git failed';
  return line.replace(/^(fatal|error):\s*/, '').trim().slice(0, 160);
}

function createGit({ timeoutMs = 15_000, execFile = childProcess.execFile, bin = 'git' } = {}) {
  // Resolves with stdout. Rejects with a short message, the exit code and git's own stderr.
  // `ok` lists exit codes that are answers rather than failures, like 1 from `git config --get`.
  function run(cwd, args, { ok = [] } = {}) {
    return new Promise((resolve, reject) => {
      const options = { cwd, env: gitEnv(cwd), timeout: timeoutMs, maxBuffer: 64 << 20, windowsHide: true, encoding: 'utf8' };
      execFile(bin, [...SAFE_CONFIG, ...args], options, (err, stdout, stderr) => {
        if (!err || ok.includes(err.code)) resolve(stdout || '');
        else reject(Object.assign(new Error(explain(err, stderr)), { exitCode: err.code, stderr: String(stderr || '') }));
      });
    });
  }
  return { run };
}

module.exports = { createGit, gitEnv, explain, redact };
