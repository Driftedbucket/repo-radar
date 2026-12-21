const test = require('node:test');
const assert = require('node:assert');
const { demoRepos, createDemoWorld } = require('../src/core/demo');

const STATES = ['error', 'conflicted', 'uncommitted', 'unpushed', 'behind', 'stale', 'clean'];
const REPO_KEYS = ['id', 'root', 'name', 'remote', 'branch', 'detached', 'upstream', 'ahead', 'behind', 'changes',
  'stashes', 'branches', 'unpushed', 'lastCommit', 'state', 'error', 'scannedAt'];
const BRANCH_KEYS = ['name', 'current', 'lastCommit', 'upstream', 'gone', 'ahead', 'behind', 'unpushed', 'merged', 'stale', 'staleReason'];

function checkShape(repo) {
  assert.deepEqual(Object.keys(repo).sort(), [...REPO_KEYS].sort(), repo.name);
  assert.ok(STATES.includes(repo.state), repo.state);
  assert.ok(repo.changes.files.length <= 50);
  for (const f of repo.changes.files) assert.match(f.status, /^[MADRU?]$/);
  for (const b of repo.branches) {
    assert.deepEqual(Object.keys(b).sort(), [...BRANCH_KEYS].sort(), `${repo.name} ${b.name}`);
    assert.equal(b.stale, b.staleReason !== null, `${repo.name} ${b.name}`);
    if (b.current) assert.equal(b.stale, false);
  }
}

test('demo repos follow the contract', () => {
  const repos = demoRepos(1_800_000_000_000);
  assert.ok(repos.length >= 20);
  assert.equal(new Set(repos.map((r) => r.id)).size, repos.length);
  for (const r of repos) checkShape(r);
});

test('the demo shows every state at least once', () => {
  const seen = new Set(demoRepos().map((r) => r.state));
  for (const s of STATES) assert.ok(seen.has(s), s);
});

test('a demo state agrees with its facts', () => {
  for (const r of demoRepos()) {
    const c = r.changes;
    if (r.state === 'conflicted') assert.ok(c.conflicted > 0, r.name);
    if (r.state === 'uncommitted') assert.ok(c.staged + c.unstaged + c.untracked > 0 && !c.conflicted, r.name);
    if (r.state === 'unpushed') assert.ok(r.unpushed > 0, r.name);
    if (r.state === 'behind') assert.ok(r.behind > 0, r.name);
    if (r.state === 'stale') assert.ok(r.branches.some((b) => b.stale), r.name);
  }
});

test('the demo world moves on one event at a time and keeps its shape', () => {
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let t = 1_800_000_000_000;
  const world = createDemoWorld({ now: () => (t += 60_000), random });
  const before = world.repos();
  let changed = 0;
  for (let i = 0; i < 40; i++) {
    const r = world.tick();
    if (r) changed += 1;
    for (const repo of world.repos()) checkShape(repo);
  }
  assert.ok(changed > 20);
  assert.equal(world.repos().length, before.length);
  assert.notDeepEqual(world.repos().map((r) => r.state), before.map((r) => r.state));
});
