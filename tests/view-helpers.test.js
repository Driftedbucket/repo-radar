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
