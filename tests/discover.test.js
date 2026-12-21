const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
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

test('home is recognised when it is named by another path to the same folder', async (t) => {
  // On Windows home can arrive as C:\\Users\\RUNNER~1 while the walk sees C:\\Users\\runneradmin.
  const base = makeTree(['home/.git', 'home/code/shop/.git']);
  t.after(() => removeTree(base));
  const alias = path.join(base, 'alias');
  fs.symlinkSync(path.join(base, 'home'), alias, 'junction');
  const repos = await findRepos([path.join(base, 'home')], { home: alias });
  assert.deepEqual(repos, [path.join(base, 'home', 'code', 'shop')]);
});

test('follows links and junctions without looping', async (t) => {
  const base = makeTree(['real/shop/.git', 'elsewhere/api/.git', 'roots/']);
  t.after(() => removeTree(base));
  fs.symlinkSync(path.join(base, 'elsewhere'), path.join(base, 'real', 'linked'), 'junction');
  fs.symlinkSync(base, path.join(base, 'real', 'loop'), 'junction');
  fs.symlinkSync(path.join(base, 'nowhere'), path.join(base, 'real', 'broken'), 'junction');
  const repos = await findRepos([path.join(base, 'real')], { maxDepth: 8 });
  assert.deepEqual(repos, [path.join(base, 'elsewhere', 'api'), path.join(base, 'real', 'shop')].sort());
});

test('overlapping roots list each repo once, and reach as deep as the nearer root allows', async (t) => {
  const base = makeTree(['a/b/c/d/.git', 'a/top/.git']);
  t.after(() => removeTree(base));
  const repos = await findRepos([base, path.join(base, 'a', 'b'), path.join(base, 'a')], { maxDepth: 2 });
  assert.deepEqual(repos, [path.join(base, 'a', 'b', 'c', 'd'), path.join(base, 'a', 'top')].sort());
});

test('a folder that cannot be read is skipped quietly', async (t) => {
  const base = makeTree(['ok/.git', 'locked/inner/.git']);
  t.after(() => removeTree(base));
  const fake = {
    ...require('fs/promises'),
    readdir: (dir, opts) => (dir.endsWith('locked') ? Promise.reject(Object.assign(new Error('EPERM'), { code: 'EPERM' })) : require('fs/promises').readdir(dir, opts)),
  };
  assert.deepEqual(await findRepos([base], { fs: fake }), [path.join(base, 'ok')]);
});

test("home's AppData and Library are not walked, but folders of that name elsewhere are", async (t) => {
  const base = makeTree(['AppData/Local/uv/cache/.git', 'Library/Caches/x/.git', 'code/AppData/.git', 'code/shop/.git']);
  t.after(() => removeTree(base));
  const repos = await findRepos([base], { home: base });
  assert.deepEqual(repos, [path.join(base, 'code', 'AppData'), path.join(base, 'code', 'shop')]);
});
