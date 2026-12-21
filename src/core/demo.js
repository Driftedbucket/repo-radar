// A pretend machine for `npm run demo`, screenshots and window tests. Shapes follow docs/CONTRACT.md.
const DAY = 86_400_000;

function branch(name, ageDays, now, extra = {}) {
  return { name, current: false, lastCommit: now - ageDays * DAY, upstream: `origin/${name}`, gone: false,
    ahead: 0, behind: 0, unpushed: 0, merged: false, stale: false, staleReason: null, ...extra };
}

function repo(name, now, extra = {}) {
  return {
    id: `demo-${name}`, root: `~/code/${name}`, name, remote: `github.com/you/${name}`,
    branch: 'main', detached: false, upstream: 'origin/main', ahead: 0, behind: 0,
    changes: { staged: 0, unstaged: 0, untracked: 0, conflicted: 0, files: [] },
    stashes: 0, branches: [branch('main', 1, now, { current: true })], unpushed: 0,
    lastCommit: now - DAY, state: 'clean', error: null, scannedAt: now, ...extra,
  };
}

function demoRepos(now = Date.now()) {
  return [
    repo('shop-api', now, { state: 'uncommitted',
      changes: { staged: 1, unstaged: 3, untracked: 2, conflicted: 0, files: [
        { path: 'src/cart.js', status: 'M' }, { path: 'src/orders.js', status: 'M' },
        { path: 'src/db.js', status: 'M' }, { path: 'src/pay.js', status: 'A' },
        { path: 'notes.txt', status: '?' }, { path: 'scratch.sql', status: '?' }] } }),
    repo('portfolio', now, { state: 'unpushed', ahead: 4, unpushed: 4,
      branches: [branch('main', 0.2, now, { current: true, ahead: 4, unpushed: 4 })] }),
    repo('thesis', now, { state: 'unpushed', remote: null, upstream: null, unpushed: 12,
      branches: [branch('main', 2, now, { current: true, upstream: null, unpushed: 12 })] }),
    repo('chat-app', now, { state: 'stale', branches: [
      branch('main', 3, now, { current: true }),
      branch('feat/typing', 41, now, { merged: true, stale: true, staleReason: 'merged' }),
      branch('fix/login', 12, now, { gone: true, upstream: null, stale: true, staleReason: 'gone' }),
      branch('spike/ws', 95, now, { unpushed: 2, upstream: null, stale: true, staleReason: 'old' })] }),
    repo('ledger', now, { state: 'conflicted', branch: 'feat/fx',
      changes: { staged: 0, unstaged: 0, untracked: 0, conflicted: 2, files: [
        { path: 'src/rates.java', status: 'U' }, { path: 'pom.xml', status: 'U' }] } }),
    repo('dotfiles', now, { state: 'behind', behind: 3, lastCommit: now - 20 * DAY }),
    repo('blog', now, { stashes: 1, lastCommit: now - 9 * DAY }),
    repo('pdf-merge', now, { lastCommit: now - 60 * DAY }),
    repo('weather', now, { lastCommit: now - 4 * DAY }),
    repo('old-zip', now, { state: 'error', error: 'git timed out after 15 s', branches: [] }),
  ];
}

module.exports = { demoRepos };
