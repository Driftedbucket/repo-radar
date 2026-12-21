// A pretend machine for `npm run demo`, screenshots and window tests. Shapes follow docs/CONTRACT.md.
const DAY = 86_400_000;

function branch(name, ageDays, now, extra = {}) {
  return { name, current: false, lastCommit: now - ageDays * DAY, upstream: `origin/${name}`, gone: false,
    ahead: 0, behind: 0, unpushed: 0, merged: false, stale: false, staleReason: null, ...extra };
}

const noChanges = () => ({ staged: 0, unstaged: 0, untracked: 0, conflicted: 0, files: [] });

function repo(name, now, extra = {}) {
  const folder = extra.folder || '~/code';
  delete extra.folder;
  return {
    id: `demo-${name}`, root: `${folder}/${name}`, name, remote: `github.com/you/${name}`,
    branch: 'main', detached: false, upstream: 'origin/main', ahead: 0, behind: 0,
    changes: noChanges(),
    stashes: 0, branches: [branch('main', 1, now, { current: true })], unpushed: 0,
    lastCommit: now - DAY, state: 'clean', error: null, scannedAt: now, ...extra,
  };
}

function files(list) {
  return list.map(([status, path]) => ({ status, path }));
}

function demoRepos(now = Date.now()) {
  return [
    repo('shop-api', now, { state: 'uncommitted', lastCommit: now - 0.3 * DAY, stashes: 2,
      changes: { staged: 1, unstaged: 3, untracked: 2, conflicted: 0, files: files([
        ['M', 'src/cart.js'], ['M', 'src/orders.js'], ['M', 'src/db.js'], ['A', 'src/pay.js'],
        ['?', 'notes.txt'], ['?', 'scratch.sql']]) },
      branches: [branch('main', 0.3, now, { current: true }),
        branch('feat/refunds', 6, now, { upstream: null, unpushed: 3 }),
        branch('fix/rounding', 52, now, { merged: true, stale: true, staleReason: 'merged' })] }),
    repo('portfolio', now, { state: 'unpushed', ahead: 4, unpushed: 4, lastCommit: now - 0.2 * DAY,
      branches: [branch('main', 0.2, now, { current: true, ahead: 4, unpushed: 4 })] }),
    repo('thesis', now, { folder: '~/OneDrive/Documents', state: 'unpushed', remote: null, upstream: null, unpushed: 12,
      lastCommit: now - 2 * DAY, branches: [branch('main', 2, now, { current: true, upstream: null, unpushed: 12 })] }),
    repo('chat-app', now, { state: 'stale', lastCommit: now - 3 * DAY, branches: [
      branch('main', 3, now, { current: true }),
      branch('feat/typing', 41, now, { merged: true, stale: true, staleReason: 'merged' }),
      branch('fix/login', 12, now, { gone: true, upstream: null, stale: true, staleReason: 'gone' }),
      branch('spike/ws', 95, now, { unpushed: 2, upstream: null, stale: true, staleReason: 'old' })] }),
    repo('ledger', now, { folder: '~/source/repos', state: 'conflicted', branch: 'feat/fx', upstream: 'origin/feat/fx', lastCommit: now - 0.1 * DAY,
      changes: { staged: 1, unstaged: 0, untracked: 0, conflicted: 2, files: files([
        ['U', 'src/main/java/Rates.java'], ['U', 'pom.xml'], ['M', 'README.md']]) },
      branches: [branch('feat/fx', 0.1, now, { current: true }), branch('main', 4, now)] }),
    repo('dotfiles', now, { state: 'behind', behind: 3, lastCommit: now - 20 * DAY,
      branches: [branch('main', 20, now, { current: true, behind: 3 })] }),
    repo('ride-share', now, { state: 'uncommitted', lastCommit: now - 0.05 * DAY, unpushed: 2, ahead: 2,
      branch: 'feat/driver-matching', upstream: 'origin/feat/driver-matching',
      changes: { staged: 0, unstaged: 9, untracked: 4, conflicted: 0, files: files([
        ['M', 'services/matching/src/match.ts'], ['M', 'services/matching/src/geo.ts'], ['M', 'services/matching/test/match.test.ts'],
        ['M', 'services/gateway/src/routes.ts'], ['D', 'services/gateway/src/legacy.ts'], ['R', 'docs/PLAN.md'],
        ['M', 'docker-compose.yml'], ['M', 'package.json'], ['M', 'package-lock.json'],
        ['?', 'services/matching/src/h3.ts'], ['?', '.env.local'], ['?', 'tmp/trace.json'], ['?', 'notes/driver-ideas.md']]) },
      branches: [branch('feat/driver-matching', 0.05, now, { current: true, ahead: 2, unpushed: 2 }),
        branch('main', 3, now), branch('feat/surge', 33, now, { stale: true, staleReason: 'old', unpushed: 1, upstream: null })] }),
    repo('food-market', now, { state: 'unpushed', ahead: 1, unpushed: 7, lastCommit: now - 0.8 * DAY, branch: 'develop', upstream: 'origin/develop',
      branches: [branch('develop', 0.8, now, { current: true, ahead: 1, unpushed: 1 }),
        branch('main', 9, now), branch('feat/expo-push', 1.5, now, { upstream: null, unpushed: 6 })] }),
    repo('cv', now, { folder: '~/OneDrive/Documents', state: 'uncommitted', remote: null, upstream: null, unpushed: 5, lastCommit: now - 1.2 * DAY,
      changes: { staged: 0, unstaged: 2, untracked: 0, conflicted: 0, files: files([['M', 'build.py'], ['M', 'cover-letter.md']]) },
      branches: [branch('main', 1.2, now, { current: true, upstream: null, unpushed: 5 })] }),
    repo('agent-peek', now, { folder: '~/OneDrive/Documents', state: 'stale', lastCommit: now - 2 * DAY, branches: [
      branch('main', 2, now, { current: true }),
      branch('feat/aquarium', 14, now, { merged: true, stale: true, staleReason: 'merged' }),
      branch('feat/bubbles', 15, now, { merged: true, stale: true, staleReason: 'merged' })] }),
    repo('port-peek', now, { folder: '~/OneDrive/Documents', lastCommit: now - 1 * DAY }),
    repo('advent-2025', now, { state: 'stale', lastCommit: now - 380 * DAY, branches: [
      branch('main', 380, now, { current: true }),
      branch('day-17-attempt', 381, now, { upstream: null, unpushed: 4, stale: true, staleReason: 'old' })] }),
    repo('recipes', now, { state: 'behind', behind: 14, lastCommit: now - 70 * DAY,
      branches: [branch('main', 70, now, { current: true, behind: 14 })] }),
    // A big one, to keep long names, long branches and the 50-file cap honest.
    repo('multi-user-task-management-system', now, { folder: '~/OneDrive/Documents/GitHub', state: 'uncommitted', lastCommit: now - 0.4 * DAY,
      branch: 'feature/index-card-photos-and-drag-to-reorder', upstream: 'origin/feature/index-card-photos-and-drag-to-reorder',
      changes: { staged: 0, unstaged: 1016, untracked: 1, conflicted: 0, files: files([
        ...Array.from({ length: 49 }, (_, i) => ['M', `frontend/node_modules_vendored/@tasks/board-components/dist/esm/card-${String(i + 1).padStart(3, '0')}.js`]),
        ['?', 'frontend/src/features/index-cards/PhotoDropZone.tsx']]) },
      branches: [branch('feature/index-card-photos-and-drag-to-reorder', 0.4, now, { current: true }),
        branch('main', 6, now),
        branch('experiment/websocket-presence-indicators-v2-do-not-merge', 120, now, { upstream: null, unpushed: 9, stale: true, staleReason: 'old' })] }),
    repo('landing-page', now, { state: 'uncommitted', lastCommit: now - 5 * DAY,
      changes: { staged: 0, unstaged: 0, untracked: 1, conflicted: 0, files: files([['?', 'hero-draft.png']]) } }),
    repo('infra', now, { folder: '~/source/repos', state: 'unpushed', detached: true, branch: null, upstream: null, unpushed: 1, lastCommit: now - 0.5 * DAY,
      branches: [branch('main', 7, now)] }),
    repo('blog', now, { stashes: 1, lastCommit: now - 9 * DAY }),
    repo('pdf-merge', now, { lastCommit: now - 60 * DAY }),
    repo('weather', now, { lastCommit: now - 4 * DAY }),
    repo('algorithms', now, { folder: '~/OneDrive/Documents', lastCommit: now - 140 * DAY }),
    repo('timetable', now, { lastCommit: now - 30 * DAY }),
    repo('budget-cli', now, { lastCommit: now - 12 * DAY }),
    repo('pixel-pets', now, { lastCommit: now - 210 * DAY }),
    repo('expense-tracker', now, { folder: '~/source/repos', lastCommit: now - 18 * DAY }),
    repo('snake-rs', now, { lastCommit: now - 45 * DAY }),
    repo('old-zip', now, { state: 'error', error: 'git timed out after 15 s', branch: null, upstream: null, branches: [], lastCommit: null }),
  ];
}

// A machine where work happens while you watch: files get edited, commits made, pushes land.
// `tick()` moves the world on by one small event and returns the repo it changed.
function createDemoWorld({ now = Date.now, random = Math.random } = {}) {
  let repos = demoRepos(now());
  const pick = (list) => list[Math.floor(random() * list.length)];
  const events = [
    // Someone starts editing a clean repo.
    (t) => {
      const r = pick(repos.filter((x) => x.state === 'clean'));
      if (!r) return null;
      const path = pick(['src/index.js', 'README.md', 'src/app.css', 'package.json', 'main.py']);
      return { ...r, state: 'uncommitted', changes: { ...noChanges(), unstaged: 1, files: [{ path, status: 'M' }] }, scannedAt: t };
    },
    // Uncommitted work becomes a commit that is not pushed yet.
    (t) => {
      const r = pick(repos.filter((x) => x.state === 'uncommitted'));
      if (!r) return null;
      const n = (r.unpushed || 0) + 1;
      return { ...r, state: 'unpushed', changes: noChanges(), ahead: r.upstream ? r.ahead + 1 : 0, unpushed: n, lastCommit: t, scannedAt: t,
        branches: r.branches.map((b) => (b.current ? { ...b, ahead: b.upstream ? b.ahead + 1 : 0, unpushed: b.unpushed + 1, lastCommit: t } : b)) };
    },
    // A push lands.
    (t) => {
      const r = pick(repos.filter((x) => x.state === 'unpushed' && x.upstream));
      if (!r) return null;
      return { ...r, state: 'clean', ahead: 0, unpushed: 0, scannedAt: t,
        branches: r.branches.map((b) => ({ ...b, ahead: 0, unpushed: 0 })) };
    },
  ];

  return {
    repos: () => repos,
    tick() {
      const t = now();
      for (let tries = 0; tries < 6; tries++) {
        const next = pick(events)(t);
        if (!next) continue;
        repos = repos.map((r) => (r.id === next.id ? next : r));
        return next;
      }
      return null;
    },
  };
}

module.exports = { demoRepos, createDemoWorld, DAY };
