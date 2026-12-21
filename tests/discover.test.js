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

test('skips dependency, build and hidden folders', async (t) => {
  const base = makeTree([
    'node_modules/pkg/.git', 'vendor/lib/.git', 'venv/x/.git', '.venv/x/.git', 'dist/.git', 'build/.git',
    'target/.git', '.cache/thing/.git', 'Node_Modules/pkg/.git', 'app/.git',
  ]);
  t.after(() => removeTree(base));
  const repos = await findRepos([base], { platform: 'win32' });
  assert.deepEqual(repos, [path.join(base, 'app')]);
});

test('skips folders the user ignores, by name or by path', async (t) => {
  const base = makeTree(['archive/old/.git', 'clients/acme/.git', 'clients/other/.git']);
  t.after(() => removeTree(base));
  const repos = await findRepos([base], { ignore: ['archive', path.join(base, 'clients', 'acme')] });
  assert.deepEqual(repos, [path.join(base, 'clients', 'other')]);
});

test('the home folder is walked into but is never a repo itself', async (t) => {
  const base = makeTree(['.git', 'code/shop/.git', 'Documents/notes/.git']);
  t.after(() => removeTree(base));
  const repos = await findRepos([base], { home: base });
  assert.deepEqual(repos, [path.join(base, 'Documents', 'notes'), path.join(base, 'code', 'shop')].sort());
  assert.deepEqual(await findRepos([base], { home: path.join(base, 'elsewhere') }), [base]);
});
