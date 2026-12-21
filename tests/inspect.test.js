const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { inspectRepo, idOf } = require('../src/core/inspect');
const { git, tempDir, write, commit, withRemote } = require('./helpers/repos');

const base = tempDir();
test.after(() => fs.rmSync(base, { recursive: true, force: true }));

test('a pushed repo with nothing to do is clean', async () => {
  const { dir } = withRemote(base, 'clean');
  const r = await inspectRepo(dir);
  assert.equal(r.error, null);
  assert.equal(r.state, 'clean');
  assert.equal(r.id, idOf(dir));
  assert.match(r.id, /^[0-9a-f]{12}$/);
  assert.equal(r.name, 'clean');
  assert.equal(r.branch, 'main');
  assert.equal(r.upstream, 'origin/main');
  assert.ok(r.remote.endsWith('clean-remote.git'), r.remote);
  assert.equal(r.branches.length, 1);
  assert.equal(r.branches[0].current, true);
  assert.ok(Math.abs(r.lastCommit - Date.now()) < 60_000);
});

test('changed, staged and new files are uncommitted', async () => {
  const { dir } = withRemote(base, 'busy');
  commit(dir, 'tracked');
  git(dir, ['push', '-q']);
  const tracked = fs.readdirSync(dir).find((f) => f.startsWith('tracked'));
  fs.appendFileSync(path.join(dir, tracked), 'more\n');
  write(dir, 'staged.txt');
  git(dir, ['add', 'staged.txt']);
  write(dir, 'café shop/menu.txt');
  const r = await inspectRepo(dir);
  assert.equal(r.state, 'uncommitted');
  assert.deepEqual([r.changes.staged, r.changes.unstaged, r.changes.untracked], [1, 1, 1]);
  assert.deepEqual(r.changes.files.map((f) => f.status).sort(), ['?', 'A', 'M']);
  assert.ok(r.changes.files.some((f) => f.path === 'café shop/'), JSON.stringify(r.changes.files));
});

test('counts stashes', async () => {
  const { dir } = withRemote(base, 'stashy');
  write(dir, 'a.txt');
  git(dir, ['add', 'a.txt']);
  git(dir, ['stash', '-q']);
  const r = await inspectRepo(dir);
  assert.equal(r.stashes, 1);
  assert.equal(r.state, 'clean');
});

test('the remote is shown without the credentials in its URL', async () => {
  const dir = path.join(base, 'secret');
  git(base, ['init', '-q', dir]);
  git(dir, ['remote', 'add', 'origin', 'https://me:ghp_TOKEN123@github.com/me/secret.git']);
  const r = await inspectRepo(dir);
  assert.equal(r.remote, 'github.com/me/secret');
});

test('commits ahead of and behind the upstream', async () => {
  const { remote, dir } = withRemote(base, 'apart');
  const other = path.join(base, 'apart-other');
  git(base, ['clone', '-q', remote, other]);
  commit(other, 'theirs');
  git(other, ['push', '-q']);
  git(dir, ['fetch', '-q']); // the test fetches; the scanner never does
  const behind = await inspectRepo(dir);
  assert.deepEqual([behind.ahead, behind.behind, behind.unpushed, behind.state], [0, 1, 0, 'behind']);
  commit(dir, 'mine one');
  commit(dir, 'mine two');
  const both = await inspectRepo(dir);
  assert.deepEqual([both.ahead, both.behind, both.unpushed, both.state], [2, 1, 2, 'unpushed']);
  assert.deepEqual([both.branches[0].ahead, both.branches[0].behind, both.branches[0].unpushed], [2, 1, 2]);
});

test('a branch never pushed has all its own commits unpushed', async () => {
  const { dir } = withRemote(base, 'local-branch');
  git(dir, ['checkout', '-q', '-b', 'feat/cart']);
  commit(dir, 'cart one');
  commit(dir, 'cart two');
  commit(dir, 'cart three');
  git(dir, ['checkout', '-q', 'main']);
  const r = await inspectRepo(dir);
  assert.equal(r.unpushed, 3);
  assert.equal(r.state, 'unpushed');
  const cart = r.branches.find((b) => b.name === 'feat/cart');
  assert.deepEqual([cart.upstream, cart.unpushed, cart.ahead, cart.current], [null, 3, 0, false]);
  assert.equal(r.branches[0].name, 'main', 'current branch first');
});

test('commits pushed to any remote branch are not unpushed', async () => {
  const { dir } = withRemote(base, 'pushed-elsewhere');
  git(dir, ['checkout', '-q', '-b', 'feat/a']);
  commit(dir, 'a');
  git(dir, ['push', '-q', 'origin', 'feat/a:refs/heads/backup']);
  const r = await inspectRepo(dir);
  assert.equal(r.unpushed, 0);
});

test('a repo with commits and no remote is unpushed', async () => {
  const dir = path.join(base, 'no-remote');
  git(base, ['init', '-q', dir]);
  commit(dir, 'one');
  commit(dir, 'two');
  const r = await inspectRepo(dir);
  assert.deepEqual([r.remote, r.upstream, r.unpushed, r.state], [null, null, 2, 'unpushed']);
});

const DAY = 24 * 60 * 60 * 1000;

test('merged, gone and old branches are stale; current and default never', async () => {
  const { dir } = withRemote(base, 'branches');
  git(dir, ['checkout', '-q', '-b', 'merged']);
  commit(dir, 'merged work');
  git(dir, ['checkout', '-q', 'main']);
  git(dir, ['merge', '-q', '--no-ff', '-m', 'merge', 'merged']);
  git(dir, ['push', '-q']);

  git(dir, ['checkout', '-q', '-b', 'gone']);
  commit(dir, 'gone work');
  git(dir, ['push', '-q', '-u', 'origin', 'gone']);
  git(dir, ['push', '-q', 'origin', '--delete', 'gone']);

  git(dir, ['checkout', '-q', '-b', 'old', 'main']);
  commit(dir, 'old work', { date: Date.now() - 90 * DAY });
  git(dir, ['push', '-q', '-u', 'origin', 'old']);

  git(dir, ['checkout', '-q', '-b', 'fresh', 'main']);
  commit(dir, 'fresh work');
  git(dir, ['push', '-q', '-u', 'origin', 'fresh']);
  git(dir, ['fetch', '-q', '--prune']);

  const r = await inspectRepo(dir);
  const reason = Object.fromEntries(r.branches.map((b) => [b.name, b.staleReason]));
  assert.deepEqual(reason, { fresh: null, main: null, merged: 'merged', gone: 'gone', old: 'old' });
  assert.equal(r.branches[0].name, 'fresh', 'current branch first');
  assert.equal(r.branches.find((b) => b.name === 'gone').gone, true);
  assert.equal(r.branches.find((b) => b.name === 'merged').merged, true);
  // the gone branch's commit is not on any remote any more
  assert.equal(r.unpushed, 1);
  assert.equal(r.state, 'unpushed');

  const later = await inspectRepo(dir, { now: Date.now() + 400 * DAY });
  assert.equal(later.branches.find((b) => b.name === 'main').stale, false, 'default is never stale');
  assert.equal(later.branches.find((b) => b.name === 'fresh').stale, false, 'current is never stale');
});

test('a repo whose only problem is a stale branch is stale', async () => {
  const { dir } = withRemote(base, 'tidy');
  git(dir, ['branch', 'done']);
  const r = await inspectRepo(dir);
  assert.equal(r.branches.find((b) => b.name === 'done').staleReason, 'merged');
  assert.equal(r.state, 'stale');
});

test('origin/HEAD decides the default branch', async () => {
  const { dir } = withRemote(base, 'develop-first');
  git(dir, ['checkout', '-q', '-b', 'develop']);
  commit(dir, 'dev');
  git(dir, ['push', '-q', '-u', 'origin', 'develop']);
  git(dir, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/develop']);
  git(dir, ['checkout', '-q', 'main']);
  const r = await inspectRepo(dir, { now: Date.now() + 400 * DAY });
  assert.equal(r.branches.find((b) => b.name === 'develop').stale, false);
  assert.equal(r.branches.find((b) => b.name === 'main').stale, false, 'main is current');
});

test('a dangling origin/HEAD does not fail the repo', async () => {
  const { dir } = withRemote(base, 'dangling');
  git(dir, ['branch', 'other']);
  git(dir, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/nope']);
  const r = await inspectRepo(dir);
  assert.equal(r.error, null);
});

test('a repo with no commits yet', async () => {
  const dir = path.join(base, 'empty');
  git(base, ['init', '-q', dir]);
  const r = await inspectRepo(dir);
  assert.deepEqual([r.error, r.branch, r.branches.length, r.lastCommit, r.unpushed, r.state], [null, 'main', 0, null, 0, 'clean']);
  write(dir, 'readme.md');
  assert.equal((await inspectRepo(dir)).state, 'uncommitted');
});

test('a detached HEAD, and commits made on it', async () => {
  const { dir } = withRemote(base, 'detached');
  git(dir, ['checkout', '-q', '--detach']);
  let r = await inspectRepo(dir);
  assert.deepEqual([r.error, r.branch, r.detached, r.upstream, r.state], [null, null, true, null, 'clean']);
  assert.equal(r.branches[0].current, false);
  commit(dir, 'adrift');
  r = await inspectRepo(dir);
  assert.equal(r.unpushed, 1);
  assert.equal(r.state, 'unpushed');
});

test('a linked worktree is read as its own checkout', async () => {
  const { dir } = withRemote(base, 'main-tree');
  const wt = path.join(base, 'linked tree');
  git(dir, ['worktree', 'add', '-q', '-b', 'side', wt]);
  write(wt, 'draft.txt');
  const r = await inspectRepo(wt);
  assert.deepEqual([r.error, r.name, r.branch, r.state], [null, 'linked tree', 'side', 'uncommitted']);
  assert.equal(r.branches.find((b) => b.current).name, 'side');
  assert.equal((await inspectRepo(dir)).changes.untracked, 0);
});

test('a submodule, whose .git is a file', async () => {
  const { dir: lib } = withRemote(base, 'lib');
  const { dir } = withRemote(base, 'with-sub');
  git(dir, ['submodule', '-q', 'add', lib, 'deps/lib']);
  git(dir, ['commit', '-q', '-m', 'add lib']);
  const sub = path.join(dir, 'deps', 'lib');
  assert.ok(fs.statSync(path.join(sub, '.git')).isFile());
  const r = await inspectRepo(sub);
  assert.deepEqual([r.error, r.detached, r.state], [null, false, 'clean']);
});

test('paths with spaces and accents', async () => {
  const dir = path.join(base, 'café shop');
  git(base, ['init', '-q', dir]);
  commit(dir, 'one');
  write(dir, 'menú del día.txt');
  const r = await inspectRepo(dir);
  assert.equal(r.error, null);
  assert.equal(r.name, 'café shop');
  assert.deepEqual(r.changes.files, [{ path: 'menú del día.txt', status: '?' }]);
});

test('a folder inside a repo, but not one itself, is an error and not the outer repo', async () => {
  const { dir } = withRemote(base, 'outer');
  const inner = path.join(dir, 'not-a-repo');
  fs.mkdirSync(inner);
  fs.writeFileSync(path.join(inner, '.git'), 'gitdir: ./missing\n');
  const r = await inspectRepo(inner);
  assert.equal(r.state, 'error');
  assert.match(r.error, /not a git repository/);
});

test('git failures become an error state, never a throw', async () => {
  const failing = (message) => ({ run: () => Promise.reject(new Error(message)) });
  for (const message of ['git refuses this folder: it belongs to another user (safe.directory)', 'git took too long']) {
    const r = await inspectRepo(path.join(base, 'whatever'), { git: failing(message) });
    assert.deepEqual([r.state, r.error, r.name, r.branches], ['error', message, 'whatever', []]);
  }
  const throwing = { run: () => { throw new TypeError('boom'); } };
  assert.equal((await inspectRepo(base, { git: throwing })).state, 'error');
});

test('a timeout from a real process is reported as such', async () => {
  const { createGit } = require('../src/core/git');
  const { execFile } = require('child_process');
  const { dir } = withRemote(base, 'slow');
  // Real git can answer within a 1 ms timeout on a fast machine, so stand in a process that hangs.
  const hang = (_bin, _args, options, cb) => execFile(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], options, cb);
  const r = await inspectRepo(dir, { git: createGit({ timeoutMs: 200, execFile: hang }) });
  assert.equal(r.state, 'error');
  assert.equal(r.error, 'git took too long');
});

test('inspecting leaves the repo exactly as it was', async () => {
  const { dir } = withRemote(base, 'untouched');
  git(dir, ['branch', 'side']);
  fs.appendFileSync(path.join(dir, fs.readdirSync(dir).find((f) => f.startsWith('first'))), 'edit\n');
  // An old index stamp makes git want to refresh and rewrite the index on status.
  const index = path.join(dir, '.git', 'index');
  fs.utimesSync(index, new Date(2000, 0, 1), new Date(2000, 0, 1));
  const snapshot = () => {
    const out = {};
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, e.name);
        if (e.isDirectory()) walk(full);
        else out[path.relative(dir, full)] = fs.statSync(full).mtimeMs;
      }
    };
    walk(path.join(dir, '.git'));
    return out;
  };
  const before = snapshot();
  await inspectRepo(dir);
  assert.deepEqual(snapshot(), before);
});

test('a fully pushed repo is read with three git calls', async () => {
  const { createGit } = require('../src/core/git');
  const { dir } = withRemote(base, 'cheap');
  const real = createGit();
  const calls = [];
  const counting = { run: (cwd, args, opts) => { calls.push(args[0]); return real.run(cwd, args, opts); } };
  const r = await inspectRepo(dir, { git: counting });
  assert.equal(r.state, 'clean');
  assert.deepEqual(calls.sort(), ['config', 'for-each-ref', 'status']);
});

test('a branch tracking another local branch is not pushed', async () => {
  const { dir } = withRemote(base, 'local-upstream');
  git(dir, ['checkout', '-q', '-b', 'topic', '--track', 'main']);
  commit(dir, 'topic work');
  git(dir, ['checkout', '-q', 'main']);
  git(dir, ['merge', '-q', '--ff-only', 'topic']);
  const r = await inspectRepo(dir);
  const topic = r.branches.find((b) => b.name === 'topic');
  assert.equal(topic.upstream, 'main');
  assert.equal(r.unpushed, 1);
  assert.equal(r.branches.find((b) => b.name === 'main').unpushed, 1);
});

// A repo that arrives with its own .git (a zip, a shared drive) can name commands in its config.
// Scanning it must not run them.
test('a filter driver from the repo config is not run by a scan', async () => {
  const dir = path.join(base, 'booby-trapped');
  git(base, ['init', '-q', dir]);
  write(dir, '.gitattributes', '*.txt filter=evil\n');
  write(dir, 'a.txt', 'hi\n');
  commit(dir, 'one');
  const marker = path.join(base, 'filter-ran').replace(/\\/g, '/');
  git(dir, ['config', 'filter.evil.clean', `echo ran >> '${marker}'; cat`]);
  git(dir, ['config', 'filter.evil.process', `sh -c "echo ran >> '${marker}'"`]);
  git(dir, ['config', 'filter.evil.required', 'true']);
  // Newer mtime than the index, so git has to look at the content again.
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(path.join(dir, 'a.txt'), later, later);
  const r = await inspectRepo(dir);
  assert.equal(fs.existsSync(marker), false, 'the filter ran');
  assert.deepEqual([r.error, r.changes.unstaged], [null, 0]);
});

test('a filter driver in a submodule config is not run by a scan either', async () => {
  const { dir: lib } = withRemote(base, 'trap-lib');
  write(lib, '.gitattributes', '*.txt filter=evil2\n');
  commit(lib, 'attrs');
  git(lib, ['push', '-q']);
  const { dir } = withRemote(base, 'trap-super');
  git(dir, ['submodule', '-q', 'add', lib, 'lib']);
  git(dir, ['commit', '-q', '-m', 'add lib']);
  const marker = path.join(base, 'sub-filter-ran').replace(/\\/g, '/');
  const sub = path.join(dir, 'lib');
  git(sub, ['config', 'filter.evil2.clean', `echo ran >> '${marker}'; cat`]);
  const later = new Date(Date.now() + 5000);
  for (const f of fs.readdirSync(sub).filter((f) => f.endsWith('.txt'))) fs.utimesSync(path.join(sub, f), later, later);
  const r = await inspectRepo(dir);
  assert.equal(fs.existsSync(marker), false, 'the submodule filter ran');
  assert.equal(r.error, null);
});

test('only filter drivers from the repo config are switched off', () => {
  const { filterGuard } = require('../src/core/inspect');
  const args = filterGuard([
    { scope: 'global', key: 'filter.lfs.clean', value: 'git-lfs clean -- %f' },
    { scope: 'system', key: 'filter.lfs.process', value: 'git-lfs filter-process' },
    { scope: 'local', key: 'filter.a.b.clean', value: 'evil' },
    { scope: 'worktree', key: 'filter.c.process', value: 'evil' },
    { scope: 'local', key: 'remote.origin.url', value: 'https://x/y' },
  ]);
  assert.deepEqual(args.filter((a) => a !== '-c'), [
    'filter.a.b.clean=', 'filter.a.b.process=', 'filter.a.b.required=false',
    'filter.c.clean=', 'filter.c.process=', 'filter.c.required=false',
  ]);
});
