const test = require('node:test');
const assert = require('node:assert');
const view = require('../src/renderer/view-helpers');

const MIN = 60_000;
const { DAY } = view;

test('ages read naturally', () => {
  const now = 1_000 * DAY;
  assert.equal(view.age(null, now), '');
  assert.equal(view.age(now - 20_000, now), 'just now');
  assert.equal(view.age(now - 59 * MIN, now), '59 min ago');
  assert.equal(view.age(now - 60 * MIN, now), '1 h ago');
  assert.equal(view.age(now - DAY, now), 'yesterday');
  assert.equal(view.age(now - 12 * DAY, now), '12 days ago');
  assert.equal(view.age(now - 95 * DAY, now), '3 months ago');
  assert.equal(view.age(now - 400 * DAY, now), 'a year ago');
  assert.equal(view.age(now - 800 * DAY, now), '2 years ago');
});

test('plural picks the right word', () => {
  assert.equal(view.plural(1, 'repo'), '1 repo');
  assert.equal(view.plural(0, 'repo'), '0 repos');
  assert.equal(view.plural(2, 'branch', 'branches'), '2 branches');
});

test('summarise counts every state, even ones nobody is in', () => {
  const s = view.summarise([{ state: 'clean' }, { state: 'clean' }, { state: 'stale' }]);
  assert.equal(s.total, 3);
  assert.equal(s.clean, 2);
  assert.equal(s.stale, 1);
  assert.equal(s.conflicted, 0);
  assert.deepEqual(Object.keys(s).slice(1), view.STATES);
});

const repo = (over = {}) => ({ id: 'a1b2c3d4e5f6', state: 'clean', ahead: 0, behind: 0, unpushed: 0,
  changes: { staged: 0, unstaged: 0, untracked: 0, conflicted: 0, files: [] }, branches: [], ...over });

test('a repo keeps its bearing between scans', () => {
  const a = view.placeBlip(repo());
  const b = view.placeBlip(repo({ state: 'uncommitted' }));
  assert.equal(a.angle, b.angle);
  assert.ok(a.angle >= 0 && a.angle < Math.PI * 2);
  assert.notEqual(view.placeBlip(repo({ id: 'ffffeeee0000' })).angle, a.angle);
});

test('blips sit in their state\'s band, closer to the centre the more is at risk', () => {
  for (const state of view.STATES) {
    for (let i = 0; i < 40; i++) {
      const { r } = view.placeBlip(repo({ id: `id${i}`, state, unpushed: i, behind: i }));
      const [lo, hi] = view.BANDS[state];
      assert.ok(r >= lo && r <= hi, `${state} ${r}`);
    }
  }
  const few = view.placeBlip(repo({ state: 'uncommitted', changes: { staged: 0, unstaged: 1, untracked: 0, conflicted: 0 } }));
  const many = view.placeBlip(repo({ state: 'uncommitted', changes: { staged: 9, unstaged: 30, untracked: 4, conflicted: 0 } }));
  assert.ok(many.r < few.r);
});

test('a thousand changed files sits deeper than thirty', () => {
  const files = (n) => repo({ state: 'uncommitted', changes: { staged: 0, unstaged: n, untracked: 0, conflicted: 0 } });
  assert.ok(view.weight(files(1016)) > view.weight(files(30)));
  assert.ok(view.weight(files(30)) > view.weight(files(2)));
  assert.equal(view.weight(files(5000)), 1);
});

test('crowded blips are spread apart and stay in their band', () => {
  const many = Array.from({ length: 24 }, (_, i) => repo({ id: `r${i}`, state: 'uncommitted',
    changes: { staged: 0, unstaged: 900 + i, untracked: 0, conflicted: 0 } }));
  const placed = many.map((r) => ({ id: r.id, state: r.state, ...view.placeBlip(r) }));
  const spread = view.spreadBlips(placed, 0.05);
  const xy = spread.map((b) => [Math.sin(b.angle) * b.r, -Math.cos(b.angle) * b.r]);
  for (let i = 0; i < xy.length; i++) {
    const [lo, hi] = view.BANDS.uncommitted;
    assert.ok(spread[i].r >= lo - 1e-9 && spread[i].r <= hi + 1e-9);
    assert.ok(spread[i].angle >= 0 && spread[i].angle < Math.PI * 2);
    for (let j = i + 1; j < xy.length; j++) {
      const d = Math.hypot(xy[i][0] - xy[j][0], xy[i][1] - xy[j][1]);
      assert.ok(d > 0.045, `${spread[i].id} and ${spread[j].id} are ${d.toFixed(3)} apart`);
    }
  }
});

test('spreading is deterministic and ignores arrival order', () => {
  const placed = ['a', 'b', 'c', 'd'].map((id) => ({ id, state: 'uncommitted', angle: 1, r: 0.3 }));
  const one = view.spreadBlips(placed);
  const two = view.spreadBlips([...placed].reverse()).reverse();
  assert.deepEqual(one, two);
  assert.notEqual(one[0].angle, one[1].angle);
});

test('blips with room to spare do not move', () => {
  const placed = [{ id: 'a', state: 'clean', angle: 0.5, r: 0.9 }, { id: 'b', state: 'clean', angle: 3, r: 0.9 }];
  assert.deepEqual(view.spreadBlips(placed), placed);
});

test('no band reaches a ring line, so the ring names stay clear', () => {
  for (const [state, [lo, hi]] of Object.entries(view.BANDS)) {
    for (const { r } of view.RINGS) assert.ok(hi < r - 0.05 || lo > r + 0.05, `${state} touches the ring at ${r}`);
  }
});

test('folders in a row start from ~ or from the swept folder', () => {
  const home = 'C:\\Users\\awike';
  assert.equal(view.shortPlace('C:\\Users\\awike\\OneDrive\\Documents\\tushinga', { home }), '~\\OneDrive\\Documents\\tushinga');
  assert.equal(view.shortPlace('c:\\users\\AWIKE\\code\\x', { home }), '~\\code\\x', 'Windows paths ignore case');
  assert.equal(view.shortPlace('D:\\work\\clients\\acme', { home, roots: ['D:\\work', 'D:\\work\\clients\\'] }), 'clients\\acme');
  assert.equal(view.shortPlace('/home/ana/src/app', { home: '/home/ana' }), '~/src/app');
  assert.equal(view.shortPlace('/home/anabel/app', { home: '/home/ana' }), '/home/anabel/app', 'a longer name is not inside');
  assert.equal(view.shortPlace('/srv/git/app', { home: '/home/ana', roots: ['/srv'] }), 'srv/git/app');
  assert.equal(view.shortPlace('/opt/app', { home: '/home/ana', roots: ['/srv'] }), '/opt/app');
  assert.equal(view.shortPlace('~/code/demo', { home: '/home/ana' }), '~/code/demo');
  assert.equal(view.shortPlace('', {}), '');
});

test('urgent states sit nearer the centre than calm ones', () => {
  const mid = (s) => (view.BANDS[s][0] + view.BANDS[s][1]) / 2;
  assert.ok(mid('conflicted') < mid('uncommitted'));
  assert.ok(mid('uncommitted') < mid('unpushed'));
  assert.ok(mid('unpushed') < mid('stale'));
  assert.ok(mid('stale') < mid('clean'));
});

test('blips flare as the sweep passes and fade to a floor', () => {
  assert.equal(view.glow(1, 1), 1);
  assert.ok(view.glow(1, 1.5) < 1);
  assert.ok(view.glow(1, 1.5) > view.glow(1, 3));
  // Just ahead of the sweep is the darkest it gets, but never gone.
  const ahead = view.glow(1, 0.99, 0.3);
  assert.ok(ahead >= 0.3 && ahead < 0.32);
  assert.equal(view.glow(1, 1 + Math.PI * 2), 1);
});

test('the reason line says what needs doing', () => {
  const now = 100 * DAY;
  const changes = (over) => ({ staged: 0, unstaged: 0, untracked: 0, conflicted: 0, files: [], ...over });
  assert.equal(view.reason(repo({ state: 'error', error: 'git timed out after 15 s' }), now), 'git timed out after 15 s');
  assert.equal(view.reason(repo({ state: 'conflicted', branch: 'feat/fx', changes: changes({ conflicted: 2 }) }), now), '2 files in conflict on feat/fx');
  assert.equal(view.reason(repo({ state: 'uncommitted', changes: changes({ unstaged: 3, staged: 1, untracked: 2 }) }), now), '3 changed, 1 staged, 2 untracked');
  assert.equal(view.reason(repo({ state: 'uncommitted', remote: 'github.com/a/b', unpushed: 2, changes: changes({ untracked: 1 }) }), now), '1 untracked, 2 commits not pushed');
  assert.equal(view.reason(repo({ state: 'unpushed', remote: 'github.com/a/b', ahead: 1, unpushed: 1 }), now), '1 commit not pushed');
  assert.equal(view.reason(repo({ state: 'unpushed', remote: null, unpushed: 12 }), now), '12 commits and no remote');
  assert.equal(view.reason(repo({ state: 'behind', behind: 3, upstream: 'origin/main' }), now), '3 commits behind origin/main');
  assert.equal(view.reason(repo({ state: 'stale', branches: [{ stale: true }, { stale: false }, { stale: true }] }), now), '2 stale branches');
  assert.equal(view.reason(repo({ lastCommit: now - 9 * DAY }), now), 'Last commit 9 days ago');
  assert.equal(view.reason(repo({ lastCommit: null }), now), 'No commits yet');
});

test('every filter chip explains what it counts', () => {
  for (const f of view.FILTERS) assert.ok(f.hint && f.hint.length > 10, f.id);
});

test('filters look at facts, so one repo can show under several', () => {
  const both = repo({ state: 'uncommitted', unpushed: 2, changes: { staged: 0, unstaged: 1, untracked: 0, conflicted: 0, files: [] } });
  assert.ok(view.inFilter(both, 'attention'));
  assert.ok(view.inFilter(both, 'uncommitted'));
  assert.ok(view.inFilter(both, 'unpushed'));
  assert.ok(!view.inFilter(both, 'clean'));
  const tidy = repo({ branches: [{ stale: true }] });
  assert.ok(view.inFilter(tidy, 'stale'));
  assert.ok(view.inFilter(tidy, 'clean'));
  assert.ok(!view.inFilter(tidy, 'attention'));
  assert.ok(view.inFilter(tidy, 'nonsense'), 'unknown filters show everything');
});

test('filter counts add up per chip', () => {
  const repos = require('../src/core/demo').demoRepos();
  const counts = view.filterCounts(repos);
  assert.equal(counts.all, repos.length);
  assert.equal(counts.clean, repos.filter((r) => r.state === 'clean').length);
  assert.ok(counts.attention > 0 && counts.attention < repos.length);
});

test('search matches name, folder, remote and branch, with either slash', () => {
  const r = repo({ name: 'shop', root: 'C:\\Users\\me\\code\\shop', remote: 'github.com/me/shop', branch: 'feat/cart' });
  for (const q of ['SHOP', 'code/shop', 'code\\shop', 'github.com/me', 'cart', '  ']) assert.ok(view.matches(r, q), q);
  assert.ok(!view.matches(r, 'ledger'));
  assert.ok(!view.matches(repo({ remote: null, branch: null, name: 'x', root: '/x' }), 'github'));
});

test('the summary line says what needs you and how fresh it is', () => {
  const now = 50 * DAY;
  const s = (over) => ({ ...view.summarise([]), ...over });
  assert.equal(view.summaryLine(s({ total: 36, uncommitted: 2, unpushed: 1, conflicted: 1, clean: 31, stale: 1 }), { lastScan: now - 2 * MIN, now }),
    '4 repos need you · 1 with stale branches · 31 clean · scanned 2 min ago');
  assert.equal(view.summaryLine(s({ total: 3, behind: 1, clean: 2 }), { now }), '1 repo needs you · 2 clean');
  assert.equal(view.summaryLine(s({ total: 5, clean: 5 }), { scanning: true, progress: { done: 38, total: 120 }, now }),
    'Nothing needs you · 5 clean · scanning 38 of 120');
  assert.equal(view.summaryLine(s({}), { scanning: true, now }), 'Sweeping for repos');
  assert.equal(view.summaryLine(s({}), { lastScan: now, now }), 'No repos found yet · scanned just now');
});

test('stale reasons read as plain words', () => {
  const now = 200 * DAY;
  assert.equal(view.staleText({ staleReason: 'merged' }, now), 'merged');
  assert.equal(view.staleText({ staleReason: 'gone' }, now), 'upstream gone');
  assert.equal(view.staleText({ staleReason: 'old', lastCommit: now - 95 * DAY - 3 * MIN }, now), 'no commits for 95 days');
  assert.equal(view.staleText({ staleReason: null }, now), '');
});

test('tracking text says where a branch stands', () => {
  assert.equal(view.trackText({ upstream: 'origin/main' }), 'up to date with origin/main');
  assert.equal(view.trackText({ upstream: 'origin/main', ahead: 2, behind: 1 }), '2 ahead, 1 behind of origin/main');
  assert.equal(view.trackText({ upstream: null }), 'not on any remote');
  const long = 'feature/index-card-photos-and-drag-to-reorder';
  assert.equal(view.trackText({ upstream: `origin/${long}`, branch: long, ahead: 1 }), '1 ahead of origin');
  assert.equal(view.trackText({ upstream: 'origin/main', branch: 'main' }), 'up to date with origin/main', 'short names stay whole');
  assert.equal(view.trackText({ upstream: `upstream/other-${long}`, branch: long }), `up to date with upstream/other-${long}`);
  assert.equal(view.trackText({ upstream: null, gone: true }), 'upstream gone');
});

test('file statuses have names', () => {
  assert.equal(view.fileStatus('?'), 'untracked');
  assert.equal(view.fileStatus('U'), 'in conflict');
  assert.equal(view.fileStatus('X'), 'changed');
});

test('push is offered only for a clean fast-forward', () => {
  const ready = repo({ branch: 'main', upstream: 'origin/main', ahead: 2 });
  assert.deepEqual(view.canPush(ready), { ok: true, why: 'Push 2 commits to origin/main' });
  assert.equal(view.canPush({ ...ready, ahead: 0 }).ok, false);
  assert.match(view.canPush({ ...ready, behind: 1 }).why, /^Pull first/);
  assert.match(view.canPush({ ...ready, upstream: null }).why, /no upstream/);
  assert.equal(view.canPush({ ...ready, detached: true, branch: null }).ok, false);
  assert.equal(view.canPush({ ...ready, error: 'boom' }).ok, false);
});

test('errors from the main process lose Electron\'s wrapping', () => {
  assert.equal(view.cleanError(new Error("Error invoking remote method 'repo:push': Error: rejected: non-fast-forward")), 'rejected: non-fast-forward');
  assert.equal(view.cleanError(new Error("Error invoking remote method 'repo:fetch': Error: No handler registered for 'repo:fetch'")),
    'This version of repo-radar cannot do that yet.');
  assert.equal(view.cleanError('plain'), 'plain');
  assert.equal(view.cleanError(null), 'Something went wrong.');
});

test('the pointer picks the nearest blip within reach', () => {
  const points = [{ id: 'a', x: 10, y: 10 }, { id: 'b', x: 20, y: 10 }];
  assert.equal(view.nearest(points, 14, 10, 8).id, 'a');
  assert.equal(view.nearest(points, 16, 11, 8).id, 'b');
  assert.equal(view.nearest(points, 50, 50, 8), null);
  assert.equal(view.nearest([], 0, 0, 8), null);
});

test('only fresh trouble pings', () => {
  const a = [{ id: 'x', state: 'clean' }, { id: 'y', state: 'uncommitted' }, { id: 'z', state: 'unpushed' }];
  assert.deepEqual(view.newProblems(null, a), []);
  const b = [{ id: 'x', state: 'uncommitted' }, { id: 'y', state: 'unpushed' }, { id: 'z', state: 'conflicted' }, { id: 'n', state: 'unpushed' }, { id: 'm', state: 'stale' }];
  assert.deepEqual(view.newProblems(a, b), ['x', 'z', 'n']);
  assert.deepEqual(view.newProblems(b, b), []);
});

test('an empty window says what to do next', () => {
  const s = (over) => ({ repos: [], scanning: false, settings: { roots: ['~/code'], staleDays: 30 }, ...over });
  assert.equal(view.emptyState(null), null);
  assert.equal(view.emptyState(s({ repos: [repo()] })), null);
  assert.equal(view.emptyState(s({ settings: { roots: [] } })).kind, 'noroots');
  assert.equal(view.emptyState(s({ scanning: true })).kind, 'scanning');
  const none = view.emptyState(s({}));
  assert.equal(none.kind, 'norepos');
  assert.match(none.text, /~\/code/);
  assert.deepEqual(none.actions, ['addRoot', 'rescan']);
});
