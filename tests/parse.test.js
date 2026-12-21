const test = require('node:test');
const assert = require('node:assert');
const { parseStatus, parseRefs, parseConfig, parseScopedConfig, cleanRemote, parseRevList, countUnpushed } = require('../src/core/parse');

const H = '78981922613b2afb6025042ff6bd878ac1994e85';
const z = (...records) => `${records.join('\0')}\0`;

test('reads the branch, upstream and how far apart they are', () => {
  const s = parseStatus(z(`# branch.oid ${H}`, '# branch.head feat/cart', '# branch.upstream origin/feat/cart', '# branch.ab +2 -5'));
  assert.equal(s.oid, H);
  assert.equal(s.branch, 'feat/cart');
  assert.equal(s.detached, false);
  assert.equal(s.upstream, 'origin/feat/cart');
  assert.equal(s.ahead, 2);
  assert.equal(s.behind, 5);
});

test('a repo with no commits yet has no oid', () => {
  const s = parseStatus(z('# branch.oid (initial)', '# branch.head main'));
  assert.equal(s.oid, null);
  assert.equal(s.branch, 'main');
  assert.equal(s.upstream, null);
});

test('a detached HEAD has no branch', () => {
  const s = parseStatus(z(`# branch.oid ${H}`, '# branch.head (detached)'));
  assert.equal(s.branch, null);
  assert.equal(s.detached, true);
});

test('counts staged, unstaged, untracked and conflicted files', () => {
  const s = parseStatus(z(
    `# branch.oid ${H}`, '# branch.head main', '# stash 3',
    `1 .M N... 100644 100644 100644 ${H} ${H} src/app.js`,
    `1 A. N... 000000 100644 100644 ${H} ${H} new file.txt`,
    `1 MM N... 100644 100644 100644 ${H} ${H} both.js`,
    `2 R. N... 100644 100644 100644 ${H} ${H} R100 docs/new name.md`, 'docs/old name.md',
    `u UU N... 100644 100644 100644 100644 ${H} ${H} ${H} merge me.js`,
    '? café shop/menu.txt',
  ));
  assert.deepEqual(
    { ...s.changes, files: undefined },
    { staged: 3, unstaged: 2, untracked: 1, conflicted: 1, files: undefined },
  );
  assert.equal(s.stashes, 3);
  assert.deepEqual(s.changes.files, [
    { path: 'src/app.js', status: 'M' },
    { path: 'new file.txt', status: 'A' },
    { path: 'both.js', status: 'M' },
    { path: 'docs/new name.md', status: 'R' },
    { path: 'merge me.js', status: 'U' },
    { path: 'café shop/menu.txt', status: '?' },
  ]);
});

test('lists at most 50 files but counts them all', () => {
  const records = ['# branch.head main'];
  for (let i = 0; i < 120; i++) records.push(`? f${i}.txt`);
  const s = parseStatus(z(...records));
  assert.equal(s.changes.untracked, 120);
  assert.equal(s.changes.files.length, 50);
});

test('empty output is a clean, unknown branch', () => {
  const s = parseStatus('');
  assert.equal(s.branch, null);
  assert.equal(s.changes.files.length, 0);
});

const ref = (...fields) => fields.join('\0');

test('reads local branches with their upstream and tracking', () => {
  const text = [
    ref('refs/heads/gone', 'aaa', '1797872690', 'refs/remotes/origin/gone', '[gone]', ''),
    ref('refs/heads/main', 'bbb', '1797872692', 'refs/remotes/origin/main', '[ahead 1, behind 4]', ''),
    ref('refs/heads/local', 'ddd', '1797872692', 'refs/heads/main', '', ''),
    ref('refs/heads/feat/café', 'ccc', '1700000000', '', '', ''),
    ref('refs/remotes/origin/HEAD', 'aaa', '1797872690', '', '', 'refs/remotes/origin/main'),
    '',
  ].join('\n');
  const { branches, originHead } = parseRefs(text);
  assert.equal(originHead, 'refs/remotes/origin/main');
  assert.deepEqual(branches, [
    { name: 'gone', oid: 'aaa', lastCommit: 1797872690000, upstream: 'origin/gone', remoteUpstream: true, gone: true, ahead: 0, behind: 0 },
    { name: 'main', oid: 'bbb', lastCommit: 1797872692000, upstream: 'origin/main', remoteUpstream: true, gone: false, ahead: 1, behind: 4 },
    { name: 'local', oid: 'ddd', lastCommit: 1797872692000, upstream: 'main', remoteUpstream: false, gone: false, ahead: 0, behind: 0 },
    { name: 'feat/café', oid: 'ccc', lastCommit: 1700000000000, upstream: null, remoteUpstream: false, gone: false, ahead: 0, behind: 0 },
  ]);
});

test('no branches and no origin/HEAD', () => {
  assert.deepEqual(parseRefs(''), { branches: [], originHead: null });
});

test('reads config entries printed with -z', () => {
  const values = parseConfig('remote.origin.url\nhttps://github.com/me/shop.git\0remote.backup.url\nD:/backup/shop\0');
  assert.equal(values.get('remote.origin.url'), 'https://github.com/me/shop.git');
  assert.equal(values.get('remote.backup.url'), 'D:/backup/shop');
  assert.equal(parseConfig('').size, 0);
});

test('remote URLs lose their credentials, scheme and .git', () => {
  const cases = [
    ['https://github.com/me/shop.git', 'github.com/me/shop'],
    ['https://me:ghp_secretToken123@github.com/me/shop.git', 'github.com/me/shop'],
    ['https://oauth2:glpat-xyz@gitlab.com/group/sub/shop', 'gitlab.com/group/sub/shop'],
    ['https://user:p%40ss@host.example:8443/shop.git/', 'host.example:8443/shop'],
    ['https://github.com/me/shop.git?token=abc', 'github.com/me/shop'],
    ['http://dev.azure.com:443/org/proj/_git/shop', 'dev.azure.com/org/proj/_git/shop'],
    ['git@github.com:me/shop.git', 'github.com/me/shop'],
    ['ssh://git@github.com:22/me/shop.git', 'github.com/me/shop'],
    ['ssh://git@git.example.com:2222/me/shop.git', 'git.example.com:2222/me/shop'],
    ['github.com:me/shop.git', 'github.com/me/shop'],
    ['C:/backup/shop.git', 'C:/backup/shop.git'],
    ['D:\\backup\\shop', 'D:\\backup\\shop'],
    ['/srv/git/shop.git', '/srv/git/shop.git'],
    ['../shop.git', '../shop.git'],
    ['file:///C:/backup/shop.git', 'C:/backup/shop.git'],
  ];
  for (const [url, expected] of cases) assert.equal(cleanRemote(url), expected, url);
  assert.equal(cleanRemote(''), null);
  assert.equal(cleanRemote(null), null);
});

test('no secret survives in any cleaned URL', () => {
  for (const url of ['https://x:SECRET@a.b/c', 'https://SECRET@a.b/c', 'https://a:b@SECRET@a.b/c', 'ssh://SECRET@a.b/c', 'SECRET@a.b:c/d', 'https://u:SEC/RET@a.b/c']) {
    assert.ok(!cleanRemote(url).includes('SECRET'), url);
  }
});

test('counts the unpushed commits of each branch from one list', () => {
  // pushed <- a <- b (main)    a <- c <- m (feat, a merge of x)    x <- pushed2
  const parents = parseRevList(['m c x', 'c a', 'x pushed2', 'b a', 'a pushed', ''].join('\n'));
  assert.equal(parents.size, 5);
  assert.equal(countUnpushed(parents, 'b'), 2);
  assert.equal(countUnpushed(parents, 'm'), 4);
  assert.equal(countUnpushed(parents, 'pushed'), 0);
  assert.equal(countUnpushed(new Map(), 'b'), 0);
});

test('a long history is walked without recursion', () => {
  const lines = [];
  for (let i = 1; i <= 50_000; i++) lines.push(`c${i} c${i - 1}`);
  assert.equal(countUnpushed(parseRevList(lines.join('\n')), 'c50000'), 50_000);
});

test('reads config entries printed with -z and --show-scope', () => {
  const entries = parseScopedConfig('global\0filter.lfs.clean\ngit-lfs clean -- %f\0local\0remote.origin.url\nhttps://x/y\0');
  assert.deepEqual(entries, [
    { scope: 'global', key: 'filter.lfs.clean', value: 'git-lfs clean -- %f' },
    { scope: 'local', key: 'remote.origin.url', value: 'https://x/y' },
  ]);
  assert.deepEqual(parseScopedConfig(''), []);
});
