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
