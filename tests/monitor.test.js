const test = require('node:test');
const assert = require('node:assert');
const { createMonitor } = require('../src/core/monitor');

const summarise = (repos) => ({ total: repos.length });
const report = (root, extra = {}) => ({ id: `id-${root}`, root, name: root.slice(1), state: 'clean', branches: [], ...extra });

function setup({ roots = ['/a', '/b'], states = {}, ...options } = {}) {
  const world = { roots, states, settings: { roots: ['/'], staleDays: 30, ignore: [] }, inspected: [], updates: [], active: 0, peak: 0 };
  const monitor = createMonitor({
    discover: async () => [...world.roots],
    inspect: async (root, opts) => {
      world.active++;
      world.peak = Math.max(world.peak, world.active);
      world.inspected.push([root, opts.staleDays]);
      await new Promise((r) => setTimeout(r, 2));
      world.active--;
      const state = world.states[root];
      if (state instanceof Error) throw state;
      return report(root, { state: state || 'clean' });
    },
    summarise,
    getSettings: () => world.settings,
    onUpdate: (s) => world.updates.push(s),
    throttleMs: 0,
    ...options,
  });
  return { monitor, world };
}

test('inspects every repo it finds, sorted by state then name', async () => {
  const { monitor } = setup({ roots: ['/c', '/a', '/b'], states: { '/b': 'unpushed', '/c': 'conflicted' } });
  await monitor.rescan();
  const state = monitor.latest();
  assert.deepEqual(state.repos.map((r) => r.name), ['c', 'b', 'a']);
  assert.deepEqual(state.summary, { total: 3 });
  assert.equal(state.scanning, false);
  assert.equal(state.progress, null);
  assert.ok(state.lastScan);
});

test('never inspects more repos at once than allowed', async () => {
  const roots = Array.from({ length: 12 }, (_, i) => `/r${i}`);
  const { monitor, world } = setup({ roots, concurrency: 3 });
  await monitor.rescan();
  assert.equal(world.peak, 3);
  assert.equal(world.inspected.length, 12);
});

test('passes staleDays from settings to the inspector', async () => {
  const { monitor, world } = setup({ roots: ['/a'] });
  world.settings = { ...world.settings, staleDays: 7 };
  await monitor.rescan();
  assert.deepEqual(world.inspected, [['/a', 7]]);
});

test('forgets repos that are no longer found', async () => {
  const { monitor, world } = setup();
  await monitor.rescan();
  world.roots = ['/b'];
  await monitor.rescan();
  assert.deepEqual(monitor.latest().repos.map((r) => r.root), ['/b']);
});

test('streams results while scanning, then reports the finished state', async () => {
  const roots = Array.from({ length: 6 }, (_, i) => `/r${i}`);
  const { monitor, world } = setup({ roots, concurrency: 1, throttleMs: 0 });
  await monitor.rescan();
  const during = world.updates.filter((u) => u.scanning);
  assert.ok(during.length >= 2, 'sent updates during the scan');
  assert.ok(during.some((u) => u.progress && u.progress.done > 0 && u.progress.done < 6));
  const last = world.updates.at(-1);
  assert.equal(last.scanning, false);
  assert.equal(last.repos.length, 6);
});

test('throttles updates during a scan', async () => {
  const roots = Array.from({ length: 20 }, (_, i) => `/r${i}`);
  const { monitor, world } = setup({ roots, concurrency: 1, throttleMs: 10_000 });
  await monitor.rescan();
  monitor.stop();
  assert.deepEqual(world.updates.map((u) => u.scanning), [true, false], 'the start at once, then only the end');
});

test('never runs two scans at once, and queues one more for the clicks in between', async () => {
  const { monitor, world } = setup({ roots: ['/a', '/b'], concurrency: 1 });
  await Promise.all([monitor.rescan(), monitor.rescan(), monitor.rescan(), monitor.rescan()]);
  assert.equal(world.peak, 1);
  assert.equal(world.inspected.length, 4, 'the first scan and one follow-up');
});

const until = async (check, ms = 2000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
};

test('inspects known repos on a timer and looks for new ones less often', async () => {
  let time = 0;
  let discovers = 0;
  const roots = ['/a'];
  const { monitor, world } = setup({
    intervalMs: 10, discoverMs: 1000, now: () => time,
    discover: async () => { discovers++; return [...roots]; },
  });
  monitor.start();
  await until(() => world.inspected.length === 1);
  time = 100;
  roots.push('/new');
  await until(() => world.inspected.length >= 3);
  assert.equal(discovers, 1, 'not yet time to look for new repos');
  assert.deepEqual(monitor.latest().repos.map((r) => r.root), ['/a']);
  time = 2000;
  await until(() => monitor.latest().repos.length === 2);
  assert.equal(discovers, 2);
  monitor.stop();
});

test('wakes for a quick look only when the last scan is old enough', async () => {
  let time = 0;
  const { monitor, world } = setup({ roots: ['/a'], now: () => time });
  await monitor.rescan();
  time = 10_000;
  await monitor.wake(30_000);
  assert.equal(world.inspected.length, 1);
  time = 60_000;
  await monitor.wake(30_000);
  assert.equal(world.inspected.length, 2);
});

test('a shorter interval after a long pause scans at once', async () => {
  let time = 0;
  const { monitor, world } = setup({ roots: ['/a'], intervalMs: 60_000, now: () => time });
  monitor.start();
  await until(() => world.inspected.length === 1);
  time = 120_000;
  monitor.setInterval(30_000);
  await until(() => world.inspected.length === 2);
  monitor.stop();
});

test('one repo failing does not stop the scan', async () => {
  const { monitor } = setup({ roots: ['/a', '/b', '/c'], states: { '/b': new Error('git exploded') } });
  await monitor.rescan();
  const repos = monitor.latest().repos;
  assert.equal(repos.length, 3);
  assert.equal(repos[0].root, '/b');
  assert.equal(repos[0].state, 'error');
  assert.equal(repos[0].error, 'git exploded');
  assert.match(repos[0].id, /^[0-9a-f]{12}$/);
});

test('a failed discovery keeps the repos it already knew', async () => {
  let fail = false;
  const { monitor } = setup({ discover: async () => { if (fail) throw new Error('disk gone'); return ['/a']; } });
  await monitor.rescan();
  fail = true;
  await monitor.rescan();
  assert.equal(monitor.latest().repos.length, 1);
});

test('rescans one repo by id and publishes it', async () => {
  const { monitor, world } = setup({ roots: ['/a', '/b'] });
  await monitor.rescan();
  world.states['/a'] = 'uncommitted';
  const sent = world.updates.length;
  const fresh = await monitor.rescanOne('id-/a');
  assert.equal(fresh.state, 'uncommitted');
  assert.equal(monitor.find('id-/a').state, 'uncommitted');
  assert.equal(world.updates.length, sent + 1);
  assert.equal(world.inspected.length, 3);
});

test('an unknown id is not rescanned', async () => {
  const { monitor, world } = setup();
  await monitor.rescan();
  assert.equal(await monitor.rescanOne('nope'), null);
  assert.equal(world.inspected.length, 2);
});

// A push rescans its repo while a full scan may be inspecting the same repo from before the push.
test('a slow scan result never overwrites a newer rescan of the same repo', async () => {
  let release;
  const world = { version: 'before', calls: 0 };
  const monitor = createMonitor({
    discover: async () => ['/a'],
    inspect: async (root) => {
      const seen = world.version;
      world.calls++;
      // The first inspection (the full scan's) is held until the rescan has finished.
      if (world.calls === 2) await new Promise((r) => { release = r; });
      return report(root, { state: seen === 'before' ? 'unpushed' : 'clean' });
    },
    summarise,
    getSettings: () => ({ roots: ['/'], staleDays: 30, ignore: [] }),
    throttleMs: 0,
  });
  await monitor.rescan();
  const slow = monitor.rescan(); // inspects /a with the 'before' state, and waits
  await new Promise((r) => setImmediate(r));
  world.version = 'after';
  assert.equal((await monitor.rescanOne('id-/a')).state, 'clean');
  release();
  await slow;
  assert.equal(monitor.latest().repos[0].state, 'clean');
});

test('a rescan finishing after a full scan dropped its repo does not bring it back', async () => {
  let release;
  const world = { roots: ['/a', '/b'], hold: false };
  const monitor = createMonitor({
    discover: async () => [...world.roots],
    inspect: async (root) => {
      if (world.hold && root === '/b') await new Promise((r) => { release = r; });
      return report(root);
    },
    summarise,
    getSettings: () => ({ roots: ['/'], staleDays: 30, ignore: [] }),
    throttleMs: 0,
  });
  await monitor.rescan();
  world.hold = true;
  const one = monitor.rescanOne('id-/b');
  world.roots = ['/a'];
  await monitor.rescan();
  release();
  assert.equal(await one, null);
  assert.deepEqual(monitor.latest().repos.map((r) => r.root), ['/a']);
});

test('an update that fails to publish does not stop the timer', async (t) => {
  t.mock.method(console, 'error', () => {});
  let failures = 0;
  const { monitor, world } = setup({
    roots: ['/a'], intervalMs: 5,
    onUpdate: () => { failures++; throw new Error('tray is gone'); },
  });
  monitor.start();
  await until(() => world.inspected.length >= 3);
  monitor.stop();
  assert.ok(failures > 0);
});

test('a started monitor alone does not keep the process alive', () => {
  const { monitor } = setup({ roots: ['/a'], intervalMs: 60_000 });
  monitor.start();
  // node --test would wait for this file forever if the timer held the event loop.
});
