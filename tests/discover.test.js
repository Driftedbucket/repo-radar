const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { findRepos } = require('../src/core/discover');
const { makeTree, removeTree } = require('./helpers/tree');

test('finds repos, worktrees and submodules by their .git', async (t) => {
  const base = makeTree(['shop/.git', 'café shop/.git', 'work/wt/.git=file', 'notes/']);
  t.after(() => removeTree(base));
  const repos = await findRepos([base]);
  assert.deepEqual(repos, [path.join(base, 'café shop'), path.join(base, 'shop'), path.join(base, 'work', 'wt')].sort());
});

test('does not look inside a repo', async (t) => {
  const base = makeTree(['shop/.git', 'shop/vendor-copy/.git', 'shop/packages/ui/.git']);
  t.after(() => removeTree(base));
  assert.deepEqual(await findRepos([base]), [path.join(base, 'shop')]);
});

test('stops at maxDepth', async (t) => {
  const base = makeTree(['a/b/c/deep/.git', 'a/shallow/.git']);
  t.after(() => removeTree(base));
  assert.deepEqual(await findRepos([base], { maxDepth: 2 }), [path.join(base, 'a', 'shallow')]);
  assert.equal((await findRepos([base], { maxDepth: 4 })).length, 2);
});

test('a root that does not exist finds nothing', async () => {
  assert.deepEqual(await findRepos([path.join(__dirname, 'no-such-folder')]), []);
});
