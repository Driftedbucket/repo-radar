const test = require('node:test');
const assert = require('node:assert');
const { createActions, gitError } = require('../src/core/actions');

const repo = (extra = {}) => ({
  id: 'r1', root: '/code/shop', name: 'shop', remote: 'github.com/me/shop', branch: 'main', detached: false,
  upstream: 'origin/main', ahead: 2, behind: 0, state: 'unpushed', error: null,
  branches: [{ name: 'main', current: true, stale: false }], ...extra,
});

// A fake git that records calls and answers from a table of 'args joined by space' -> stdout | Error.
function setup({ seen = repo(), fresh = seen, answers = {} } = {}) {
  const world = { calls: [], refreshes: 0, seen, fresh };
  const actions = createActions({
    find: (id) => (id === world.seen?.id ? world.seen : null),
    refresh: async () => { world.refreshes++; return world.fresh; },
    git: {
      run: async (cwd, args) => {
        world.calls.push(args.join(' '));
        const answer = answers[args.join(' ')];
        if (answer instanceof Error) throw answer;
        return answer || '';
      },
    },
  });
  return { actions, world };
}

test('fetches with prune and rescans after', async () => {
  const { actions, world } = setup();
  assert.deepEqual(await actions.fetch('r1'), { ok: true, message: 'Fetched shop.' });
  assert.deepEqual(world.calls, ['fetch --prune']);
  assert.equal(world.refreshes, 1);
});

test('says how far behind a fetch left the branch', async () => {
  const { actions } = setup({ fresh: repo({ behind: 3 }) });
  assert.equal((await actions.fetch('r1')).message, 'Fetched shop. main is 3 behind origin/main.');
});

test('an unknown id runs nothing', async () => {
  const { actions, world } = setup();
  const result = await actions.fetch('../../etc');
  assert.equal(result.ok, false);
  assert.deepEqual(world.calls, []);
});

test('a repo without a remote is not fetched', async () => {
  const { actions, world } = setup({ seen: repo({ remote: null }) });
  assert.equal((await actions.fetch('r1')).ok, false);
  assert.deepEqual(world.calls, []);
});

test('a failed fetch says what git said and still rescans', async () => {
  const err = Object.assign(new Error('Command failed'), { stderr: "fatal: unable to access 'https://x/': Could not resolve host: x\n" });
  const { actions, world } = setup({ answers: { 'fetch --prune': err } });
  const result = await actions.fetch('r1');
  assert.equal(result.ok, false);
  assert.equal(result.message, "unable to access 'https://x/': Could not resolve host: x");
  assert.equal(world.refreshes, 1);
});

test('one action per repo at a time', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const slow = createActions({
    find: () => repo(),
    refresh: async () => repo(),
    git: { run: () => gate },
  });
  const first = slow.fetch('r1');
  const second = await slow.fetch('r1');
  assert.equal(second.ok, false);
  assert.match(second.message, /busy/);
  release('');
  assert.equal((await first).ok, true);
});

test('picks the error line out of git output', () => {
  assert.equal(gitError({ stderr: "error: the branch 'x' is not fully merged.\nhint: run git branch -D x\n" }), "the branch 'x' is not fully merged.");
  assert.equal(gitError(new Error('spawn git ENOENT')), 'spawn git ENOENT');
});

const pushAnswers = { 'config --get branch.main.remote': 'origin\n', 'config --get branch.main.merge': 'refs/heads/main\n' };

test('pushes the current branch to its own upstream', async () => {
  const { actions, world } = setup({ answers: pushAnswers });
  assert.deepEqual(await actions.push('r1'), { ok: true, message: 'Pushed 2 commits from main to origin/main.' });
  assert.equal(world.calls.at(-1), 'push -- origin refs/heads/main:refs/heads/main');
  assert.equal(world.refreshes, 2, 'checks before and rescans after');
});

test('refuses to push a branch that is behind', async () => {
  const { actions, world } = setup({ fresh: repo({ behind: 1 }), answers: pushAnswers });
  const result = await actions.push('r1');
  assert.equal(result.ok, false);
  assert.match(result.message, /1 behind origin\/main\. Pull first/);
  assert.ok(!world.calls.some((c) => c.startsWith('push')));
});

test('refuses to push when the branch changed since the user looked', async () => {
  const { actions, world } = setup({ fresh: repo({ branch: 'feat/x' }), answers: pushAnswers });
  assert.match((await actions.push('r1')).message, /on feat\/x now, not main/);
  assert.ok(!world.calls.some((c) => c.startsWith('push')));
});

test('refuses to push without an upstream, with nothing to push, or when detached', async () => {
  for (const [fresh, why] of [
    [repo({ upstream: null }), /no upstream/],
    [repo({ ahead: 0 }), /nothing to push/],
    [repo({ detached: true, branch: null }), /not on a branch/],
    [repo({ error: 'git timed out' }), /Could not read/],
  ]) {
    const { actions, world } = setup({ fresh, answers: pushAnswers });
    const result = await actions.push('r1');
    assert.equal(result.ok, false);
    assert.match(result.message, why);
    assert.deepEqual(world.calls, []);
  }
});

test('a rejected push says why', async () => {
  const answers = { ...pushAnswers, 'push -- origin refs/heads/main:refs/heads/main': Object.assign(new Error('x'), { stderr: 'error: failed to push some refs to github.com/me/shop\n' }) };
  const { actions } = setup({ answers });
  assert.deepEqual(await actions.push('r1'), { ok: false, message: 'failed to push some refs to github.com/me/shop' });
});

test('refuses to push to a local upstream', async () => {
  const { actions, world } = setup({ answers: { ...pushAnswers, 'config --get branch.main.remote': '.\n' } });
  assert.equal((await actions.push('r1')).ok, false);
  assert.ok(!world.calls.some((c) => c.startsWith('push')));
});

const withBranches = (...branches) => repo({ branches: [{ name: 'main', current: true, stale: false }, ...branches] });
const stale = (name, extra = {}) => ({ name, current: false, stale: true, staleReason: 'merged', ...extra });
const headIsMain = { 'symbolic-ref --quiet --short refs/remotes/origin/HEAD': 'origin/main\n' };

test('deletes a stale branch with -d', async () => {
  const seen = withBranches(stale('feat/old'));
  const { actions, world } = setup({ seen, answers: headIsMain });
  assert.deepEqual(await actions.deleteBranch('r1', 'feat/old'), { ok: true, message: 'Deleted feat/old.' });
  assert.equal(world.calls.at(-1), 'branch -d -- feat/old');
  assert.ok(!world.calls.some((c) => c.includes('-D')));
});

test('refuses a branch the user was not shown as stale', async () => {
  const seen = withBranches({ name: 'feat/live', current: false, stale: false });
  const { actions, world } = setup({ seen });
  for (const name of ['feat/live', 'nope', '-D', '--force']) {
    assert.equal((await actions.deleteBranch('r1', name)).ok, false);
  }
  assert.deepEqual(world.calls, []);
});

test('refuses the current branch and the default branch', async () => {
  const { actions: a1, world: w1 } = setup({ seen: withBranches(stale('feat/x')), fresh: repo({ branch: 'feat/x', branches: [stale('feat/x', { current: true })] }) });
  assert.match((await a1.deleteBranch('r1', 'feat/x')).message, /checked out/);
  assert.deepEqual(w1.calls, []);
  const { actions: a2, world: w2 } = setup({ seen: withBranches(stale('trunk')), answers: { 'symbolic-ref --quiet --short refs/remotes/origin/HEAD': 'origin/trunk\n' } });
  assert.match((await a2.deleteBranch('r1', 'trunk')).message, /default branch/);
  assert.ok(!w2.calls.some((c) => c.startsWith('branch')));
});

test('refuses a branch that is no longer stale', async () => {
  const { actions, world } = setup({ seen: withBranches(stale('feat/x')), fresh: withBranches({ name: 'feat/x', current: false, stale: false }) });
  assert.match((await actions.deleteBranch('r1', 'feat/x')).message, /not stale any more/);
  assert.ok(!world.calls.some((c) => c.startsWith('branch')));
});

test('explains when git keeps an unmerged branch', async () => {
  const err = Object.assign(new Error('x'), { stderr: "error: the branch 'spike' is not fully merged.\nhint: If you are sure you want to delete it, run 'git branch -D spike'\n" });
  const { actions } = setup({ seen: withBranches(stale('spike', { staleReason: 'old' })), answers: { ...headIsMain, 'branch -d -- spike': err } });
  const result = await actions.deleteBranch('r1', 'spike');
  assert.equal(result.ok, false);
  assert.match(result.message, /not merged, so git kept it/);
});

test('a branch or remote named like an option is passed to git after --', async () => {
  const { actions, world } = setup({ seen: withBranches(stale('-D'), stale('--force')), answers: headIsMain });
  await actions.deleteBranch('r1', '-D');
  await actions.deleteBranch('r1', '--force');
  assert.deepEqual(world.calls.filter((c) => c.startsWith('branch')), ['branch -d -- -D', 'branch -d -- --force']);
  const { actions: a2, world: w2 } = setup({
    seen: repo(),
    answers: { 'config --get branch.main.remote': '--receive-pack=calc\n', 'config --get branch.main.merge': 'refs/heads/main\n' },
  });
  await a2.push('r1');
  assert.equal(w2.calls.at(-1), 'push -- --receive-pack=calc refs/heads/main:refs/heads/main');
});

test('a token in a remote URL never reaches the window in an error', async () => {
  const err = Object.assign(new Error('x'), { stderr: "fatal: unable to access 'https://me:ghp_s3cret@github.com/me/shop.git/': Could not resolve host\n" });
  const { actions } = setup({ answers: { 'fetch --prune': err } });
  const result = await actions.fetch('r1');
  assert.equal(result.message, "unable to access 'https://github.com/me/shop.git/': Could not resolve host");
});
