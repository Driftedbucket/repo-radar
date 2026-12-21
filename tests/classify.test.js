const test = require('node:test');
const assert = require('node:assert');
const { STATES, stateOf, summarise } = require('../src/core/classify');

const report = (over = {}) => ({
  error: null, ahead: 0, behind: 0, unpushed: 0, branches: [],
  ...over,
  changes: { staged: 0, unstaged: 0, untracked: 0, conflicted: 0, files: [], ...over.changes },
});

test('states come in the contract order', () => {
  assert.deepEqual(STATES, ['error', 'conflicted', 'uncommitted', 'unpushed', 'behind', 'stale', 'clean']);
});

test('the most pressing state wins', () => {
  const everything = { unpushed: 2, behind: 1, branches: [{ stale: true }], changes: { untracked: 1, conflicted: 1 } };
  assert.equal(stateOf(report({ ...everything, error: 'git took too long' })), 'error');
  assert.equal(stateOf(report(everything)), 'conflicted');
  assert.equal(stateOf(report({ ...everything, changes: { untracked: 1 } })), 'uncommitted');
  assert.equal(stateOf(report({ unpushed: 2, behind: 1, branches: [{ stale: true }] })), 'unpushed');
  assert.equal(stateOf(report({ behind: 1, branches: [{ stale: true }] })), 'behind');
  assert.equal(stateOf(report({ branches: [{ stale: false }, { stale: true }] })), 'stale');
  assert.equal(stateOf(report()), 'clean');
});

test('staged, unstaged and untracked files all count as uncommitted', () => {
  for (const kind of ['staged', 'unstaged', 'untracked']) {
    assert.equal(stateOf(report({ changes: { [kind]: 1 } })), 'uncommitted', kind);
  }
});

test('being ahead of the upstream is unpushed', () => {
  assert.equal(stateOf(report({ ahead: 1 })), 'unpushed');
});

test('summarise counts repos per state', () => {
  const reports = [report(), report({ behind: 2 }), report({ error: 'x' }), report()];
  assert.deepEqual(summarise(reports), {
    total: 4, error: 1, conflicted: 0, uncommitted: 0, unpushed: 0, behind: 1, stale: 0, clean: 2,
  });
  assert.deepEqual(summarise([report({ state: 'stale' })]).stale, 1);
  assert.equal(summarise([]).total, 0);
});
