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
