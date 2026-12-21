// The whole path with real git: repos and a bare remote in a temp folder, found by findRepos,
// inspected by the monitor with the real inspectRepo, then changed by the real actions.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { git, tempDir, write, commit, withRemote } = require('./helpers/repos');

const base = tempDir('repo-radar-e2e-');
// The app's own git calls read the environment: keep them off this machine's git config too.
const emptyConfig = path.join(base, 'empty-gitconfig');
fs.writeFileSync(emptyConfig, '');
process.env.GIT_CONFIG_NOSYSTEM = '1';
process.env.GIT_CONFIG_GLOBAL = emptyConfig;

const { findRepos } = require('../src/core/discover');
const { inspectRepo } = require('../src/core/inspect');
const { summarise } = require('../src/core/classify');
const { createGit } = require('../src/core/git');
const { createMonitor } = require('../src/core/monitor');
const { createActions } = require('../src/core/actions');

test.after(() => fs.rmSync(base, { recursive: true, force: true }));

const code = path.join(base, 'code');
const elsewhere = path.join(base, 'elsewhere');
fs.mkdirSync(code);
fs.mkdirSync(elsewhere);
const DAY = 24 * 60 * 60 * 1000;

// Another machine pushing to the same remote.
function pushFromElsewhere(remote, name) {
  const dir = path.join(elsewhere, `${name}-${Math.random().toString(36).slice(2)}`);
  git(base, ['clone', '-q', remote, dir]);
  commit(dir, `from elsewhere ${name}`);
  git(dir, ['push', '-q']);
}

const remoteHead = (remote, ref = 'main') => git(remote, ['rev-parse', ref]).trim();
const localBranches = (dir) => git(dir, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']).split('\n').filter(Boolean).sort();

function build() {
  const repos = {};
  repos.clean = withRemote(code, 'clean');

  repos.dirty = withRemote(code, 'dirty');
  write(repos.dirty.dir, 'notes.txt');

  repos.ahead = withRemote(code, 'ahead');
  commit(repos.ahead.dir, 'not pushed yet');

  // Behind and ahead at once: a push could only be rejected or need a merge.
  repos.diverged = withRemote(code, 'diverged');
  pushFromElsewhere(repos.diverged.remote, 'diverged');
  git(repos.diverged.dir, ['fetch', '-q']);
  commit(repos.diverged.dir, 'local only');

  repos.behind = withRemote(code, 'behind');

  // A finished branch merged into main, and one named like an option.
  repos.stale = withRemote(code, 'stale');
  git(repos.stale.dir, ['checkout', '-q', '-b', 'feat/done']);
  commit(repos.stale.dir, 'done');
  git(repos.stale.dir, ['checkout', '-q', 'main']);
  git(repos.stale.dir, ['merge', '-q', '--no-ff', '-m', 'merge done', 'feat/done']);
  git(repos.stale.dir, ['push', '-q']);
  git(repos.stale.dir, ['branch', 'feat/also']);
  git(repos.stale.dir, ['update-ref', 'refs/heads/-D', 'HEAD']);

  // An old spike whose commits are nowhere else.
  repos.spiky = withRemote(code, 'spiky');
  git(repos.spiky.dir, ['checkout', '-q', '-b', 'spike']);
  commit(repos.spiky.dir, 'idea', { date: Date.now() - 100 * DAY });
  git(repos.spiky.dir, ['checkout', '-q', 'main']);
  return repos;
}

test('finds, inspects and acts on real repos end to end', async (t) => {
  const repos = build();
  const settings = { roots: [code], staleDays: 30, ignore: [], remind: false };

  const found = await findRepos([code]);
  assert.deepEqual(found.map((r) => path.basename(r)).sort(), ['ahead', 'behind', 'clean', 'dirty', 'diverged', 'spiky', 'stale']);

  const git1 = createGit({});
  const monitor = createMonitor({
    discover: (roots, options) => findRepos(roots, options),
    inspect: (root, { staleDays }) => inspectRepo(root, { git: git1, staleDays }),
    summarise,
    getSettings: () => settings,
    throttleMs: 0,
  });
  t.after(() => monitor.stop());
  await monitor.rescan();

  const byName = (name) => monitor.latest().repos.find((r) => r.name === name);
  const states = Object.fromEntries(monitor.latest().repos.map((r) => [r.name, r.state]));
  assert.deepEqual(states, {
    clean: 'clean', dirty: 'uncommitted', ahead: 'unpushed', diverged: 'unpushed',
    behind: 'clean', stale: 'stale', spiky: 'unpushed',
  });
  assert.equal(monitor.latest().summary.total, 7);
  assert.deepEqual([byName('diverged').ahead, byName('diverged').behind], [1, 1]);
  const staleBranches = byName('stale').branches.filter((b) => b.stale).map((b) => [b.name, b.staleReason]).sort();
  assert.deepEqual(staleBranches, [['-D', 'merged'], ['feat/also', 'merged'], ['feat/done', 'merged']]);
  assert.equal(byName('spiky').branches.find((b) => b.name === 'spike').staleReason, 'old');

  const actions = createActions({ find: monitor.find, refresh: monitor.rescanOne, git: createGit({ timeoutMs: 30_000 }) });

  await t.test('pushes a fast-forward, and the repo turns clean', async () => {
    const { dir, remote } = repos.ahead;
    const result = await actions.push(byName('ahead').id);
    assert.deepEqual(result, { ok: true, message: 'Pushed 1 commit from main to origin/main.' });
    assert.equal(remoteHead(remote), git(dir, ['rev-parse', 'HEAD']).trim());
    assert.equal(byName('ahead').state, 'clean');
  });

  await t.test('refuses to push a branch that is behind, and the remote is untouched', async () => {
    const before = remoteHead(repos.diverged.remote);
    const result = await actions.push(byName('diverged').id);
    assert.equal(result.ok, false);
    assert.match(result.message, /1 behind origin\/main\. Pull first/);
    assert.equal(remoteHead(repos.diverged.remote), before);
  });

  await t.test('fetch brings news from the remote and says how far behind', async () => {
    pushFromElsewhere(repos.behind.remote, 'behind');
    const result = await actions.fetch(byName('behind').id);
    assert.deepEqual(result, { ok: true, message: 'Fetched behind. main is 1 behind origin/main.' });
    assert.equal(byName('behind').state, 'behind');
  });

  await t.test('deletes a merged stale branch, even one named like an option', async () => {
    const { id } = byName('stale');
    assert.deepEqual(await actions.deleteBranch(id, 'feat/done'), { ok: true, message: 'Deleted feat/done.' });
    assert.deepEqual(await actions.deleteBranch(id, '-D'), { ok: true, message: 'Deleted -D.' });
    assert.deepEqual(localBranches(repos.stale.dir), ['feat/also', 'main']);
  });

  await t.test('refuses an unmerged branch, and git keeps it', async () => {
    const result = await actions.deleteBranch(byName('spiky').id, 'spike');
    assert.equal(result.ok, false);
    assert.match(result.message, /not merged, so git kept it/);
    assert.deepEqual(localBranches(repos.spiky.dir), ['main', 'spike']);
  });

  await t.test('refuses the branch that was checked out after the scan', async () => {
    const { id } = byName('stale');
    git(repos.stale.dir, ['checkout', '-q', 'feat/also']);
    const result = await actions.deleteBranch(id, 'feat/also');
    assert.equal(result.ok, false);
    assert.match(result.message, /checked out/);
    assert.deepEqual(localBranches(repos.stale.dir), ['feat/also', 'main']);
  });

  await t.test('refuses the default branch and branches never shown as stale', async () => {
    const { id } = byName('clean');
    for (const name of ['main', '../../outside', '--force']) {
      assert.equal((await actions.deleteBranch(id, name)).ok, false, name);
    }
    assert.deepEqual(localBranches(repos.clean.dir), ['main']);
  });
});
