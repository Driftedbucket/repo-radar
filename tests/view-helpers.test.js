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
