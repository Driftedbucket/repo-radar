// Pure helpers for the window. Loaded as a plain script in the page and with require() in tests.
(function (root) {
  const DAY = 86_400_000;

  // The contract's order, most pressing first.
  const STATES = ['error', 'conflicted', 'uncommitted', 'unpushed', 'behind', 'stale', 'clean'];

  const STATE_TITLES = {
    error: 'Could not read',
    conflicted: 'Conflicts to resolve',
    uncommitted: 'Uncommitted work',
    unpushed: 'Not pushed',
    behind: 'Behind their remote',
    stale: 'Stale branches',
    clean: 'Clean',
  };

  function plural(n, one, many = `${one}s`) {
    return `${n} ${n === 1 ? one : many}`;
  }

  // "just now", "5 min ago", "3 h ago", "yesterday", "12 days ago", "3 months ago".
  function age(then, now) {
    if (!then) return '';
    const minutes = Math.floor((now - then) / 60_000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} h ago`;
    const days = Math.floor(hours / 24);
    if (days === 1) return 'yesterday';
    if (days < 60) return `${days} days ago`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months} months ago`;
    const years = Math.floor(days / 365);
    return years === 1 ? 'a year ago' : `${years} years ago`;
  }

  const wholeDays = (then, now) => Math.max(0, Math.floor((now - then) / DAY));

  // Counts by state. The main process sends one, but a window should not break without it.
  function summarise(repos) {
    const out = { total: repos.length };
    for (const s of STATES) out[s] = 0;
    for (const r of repos) if (r.state in out) out[r.state] += 1;
    return out;
  }

  // A steady number from a name, so a repo keeps its bearing on the scope between runs.
  function hash(text) {
    let h = 2166136261;
    for (const c of String(text)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
    return (h ^ (h >>> 15)) >>> 0;
  }

  // The scope's rings, as a share of its radius, and what lives inside each. Their names are
  // written on the ring lines, so the bands below leave a clear lane either side of every ring.
  const RINGS = [
    { r: 0.4, label: 'work in progress' },
    { r: 0.66, label: 'to push or pull' },
    { r: 0.85, label: 'stale branches' },
    { r: 1, label: 'clean' },
  ];

  // How far from the centre each state lives, as a share of the scope's radius. The nearer the
  // middle, the sooner it needs you.
  const BANDS = {
    error: [0.08, 0.2],
    conflicted: [0.05, 0.17],
    uncommitted: [0.13, 0.345],
    unpushed: [0.465, 0.6],
    behind: [0.47, 0.605],
    stale: [0.725, 0.79],
    clean: [0.91, 0.945],
  };

  // How much work is at risk, 0 to 1, used to pull a blip towards the inner edge of its band.
  // Counted on a log scale: 1016 changed files should sit deeper than 30, not at the same spot.
  const towards = (n, many) => Math.min(1, Math.log1p(Math.max(0, n)) / Math.log1p(many));
  function weight(repo) {
    const c = repo.changes || {};
    if (repo.state === 'conflicted') return towards(c.conflicted || 0, 12);
    if (repo.state === 'uncommitted') return towards((c.staged || 0) + (c.unstaged || 0) + (c.untracked || 0), 1000);
    if (repo.state === 'unpushed') return towards(repo.unpushed || repo.ahead || 0, 50);
    if (repo.state === 'behind') return towards(repo.behind || 0, 50);
    if (repo.state === 'stale') return towards((repo.branches || []).filter((b) => b.stale).length, 12);
    return 0;
  }

  // Bearing in radians clockwise from north, and distance from the centre from 0 to 1.
  function placeBlip(repo) {
    const h = hash(repo.id);
    const [lo, hi] = BANDS[repo.state] || BANDS.clean;
    const jitter = ((h >>> 12) % 1000) / 1000; // spreads blips of equal weight across the band
    const r = hi - (hi - lo) * (0.5 * weight(repo) + 0.5 * jitter);
    return { angle: ((h % 3600) / 3600) * Math.PI * 2, r };
  }

  // Blips that would sit on each other are pushed apart, each staying inside its own band.
  // Works on the unit scope; `gap` is the closest two blips may be, as a share of the radius.
  // The same repos always come out in the same places, whatever order they arrive in.
  function spreadBlips(placed, gap = 0.055, rounds = 60) {
    const TAU = Math.PI * 2;
    const pts = placed.map((b, i) => {
      const [lo, hi] = BANDS[b.state] || BANDS.clean;
      return { i, id: String(b.id), lo, hi, x: Math.sin(b.angle) * b.r, y: -Math.cos(b.angle) * b.r };
    }).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : a.i - b.i));
    for (let round = 0; round < rounds; round++) {
      let crowded = false;
      for (let m = 0; m < pts.length; m++) {
        for (let n = m + 1; n < pts.length; n++) {
          const a = pts[m];
          const b = pts[n];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          const d = Math.hypot(dx, dy);
          if (d >= gap) continue;
          crowded = true;
          a.moved = b.moved = true;
          if (d < 1e-9) { // the same spot: part them along a bearing of their own
            const t = (hash(a.id + b.id) % 3600) / 3600 * TAU;
            dx = Math.cos(t); dy = Math.sin(t);
          } else { dx /= d; dy /= d; }
          const push = (gap - d) / 2;
          a.x -= dx * push; a.y -= dy * push;
          b.x += dx * push; b.y += dy * push;
        }
      }
      for (const p of pts) { // back inside the band
        const r = Math.hypot(p.x, p.y) || 1e-9;
        const k = Math.min(p.hi, Math.max(p.lo, r)) / r;
        p.x *= k; p.y *= k;
      }
      if (!crowded) break;
    }
    const out = placed.map((b) => ({ ...b }));
    for (const p of pts) {
      if (!p.moved) continue; // untouched blips keep their exact place
      out[p.i].r = Math.hypot(p.x, p.y);
      out[p.i].angle = (Math.atan2(p.x, -p.y) + TAU) % TAU;
    }
    return out;
  }

  // Phosphor afterglow: a blip flares as the sweep crosses it, then fades over most of a turn
  // to a floor that keeps it findable. Both angles in radians, clockwise from north.
  function glow(blipAngle, sweepAngle, floor = 0.3) {
    const TAU = Math.PI * 2;
    const behind = (((sweepAngle - blipAngle) % TAU) + TAU) % TAU;
    return floor + (1 - floor) * Math.exp(-behind / 1.4);
  }

  // Why a repo is on the radar, in one short line.
  function reason(repo, now) {
    const c = repo.changes || {};
    const unpushed = repo.unpushed || repo.ahead || 0;
    const notPushed = () => (repo.remote ? `${plural(unpushed, 'commit')} not pushed` : `${plural(unpushed, 'commit')} and no remote`);
    switch (repo.state) {
      case 'error':
        return repo.error || 'Could not read this repo';
      case 'conflicted':
        return `${plural(c.conflicted, 'file')} in conflict${repo.branch ? ` on ${repo.branch}` : ''}`;
      case 'uncommitted': {
        const parts = [];
        if (c.unstaged) parts.push(`${c.unstaged} changed`);
        if (c.staged) parts.push(`${c.staged} staged`);
        if (c.untracked) parts.push(`${c.untracked} untracked`);
        const line = parts.length ? parts.join(', ') : 'Uncommitted changes';
        return unpushed ? `${line}, ${notPushed()}` : line;
      }
      case 'unpushed':
        return notPushed();
      case 'behind':
        return `${plural(repo.behind, 'commit')} behind ${repo.upstream || 'its remote'}`;
      case 'stale':
        return plural((repo.branches || []).filter((b) => b.stale).length, 'stale branch', 'stale branches');
      default:
        return repo.lastCommit ? `Last commit ${age(repo.lastCommit, now)}` : 'No commits yet';
    }
  }

  // Filters look at the facts, not only the one-word state: a repo with uncommitted files and
  // unpushed commits shows under both.
  const FILTERS = [
    { id: 'attention', label: 'Needs attention', hint: 'Repos that could not be read, or have conflicts, uncommitted work, unpushed commits or commits to pull', test: (r) => ['error', 'conflicted', 'uncommitted', 'unpushed', 'behind'].includes(r.state) },
    { id: 'uncommitted', label: 'Uncommitted', hint: 'Every repo with uncommitted files, even if it has a more pressing problem too', test: (r) => { const c = r.changes || {}; return (c.conflicted || 0) + (c.staged || 0) + (c.unstaged || 0) + (c.untracked || 0) > 0; } },
    { id: 'unpushed', label: 'Unpushed', hint: 'Every repo with commits that are not pushed, on any branch', test: (r) => (r.unpushed || 0) > 0 || (r.ahead || 0) > 0 },
    { id: 'stale', label: 'Stale', hint: 'Every repo with at least one stale branch', test: (r) => (r.branches || []).some((b) => b.stale) },
    { id: 'clean', label: 'Clean', hint: 'Repos with nothing to do', test: (r) => r.state === 'clean' },
    { id: 'all', label: 'All', hint: 'Every repo found', test: () => true },
  ];

  function inFilter(repo, id) {
    const f = FILTERS.find((x) => x.id === id) || FILTERS[FILTERS.length - 1];
    return f.test(repo);
  }

  function filterCounts(repos) {
    const out = {};
    for (const f of FILTERS) out[f.id] = repos.filter(f.test).length;
    return out;
  }

  // Search finds a repo by its name, folder, remote or current branch. Slashes match either way.
  function matches(repo, query) {
    const q = query.trim().toLowerCase().replace(/\\/g, '/');
    if (!q) return true;
    return [repo.name, repo.root, repo.remote, repo.branch]
      .some((t) => t && t.toLowerCase().replace(/\\/g, '/').includes(q));
  }

  // A repo's folder, short enough for a list row: inside your home folder it starts with ~,
  // inside a swept folder it starts with that folder's name. The start is kept; the end is the
  // repo's own name, already on the line above.
  function shortPlace(root, { home = '', roots = [] } = {}) {
    if (!root) return '';
    const windows = /^[a-z]:[\\/]|\\/i.test(root);
    const norm = (p) => { const t = p.replace(/[\\/]+$/, '').replace(/\\/g, '/'); return windows ? t.toLowerCase() : t; };
    const sep = root.includes('\\') ? '\\' : '/';
    const inside = (base) => {
      if (!base) return null;
      const b = norm(base);
      const p = norm(root);
      return p.startsWith(`${b}/`) ? root.slice(base.replace(/[\\/]+$/, '').length + 1) : null;
    };
    const fromHome = inside(home);
    if (fromHome !== null) return `~${sep}${fromHome}`;
    const base = [...roots].sort((a, b) => b.length - a.length).find((r) => inside(r) !== null);
    if (base) {
      const name = base.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || base;
      return `${name}${sep}${inside(base)}`;
    }
    return root;
  }

  const NEEDS_YOU = ['error', 'conflicted', 'uncommitted', 'unpushed', 'behind'];

  // The masthead line: what needs you, what is fine, and how fresh the picture is.
  function summaryLine(summary, { lastScan = null, scanning = false, progress = null, now = Date.now() } = {}) {
    const sweep = scanning
      ? (progress && progress.total ? `scanning ${progress.done} of ${progress.total}` : 'scanning')
      : lastScan ? `scanned ${age(lastScan, now)}` : '';
    if (!summary.total) return scanning ? 'Sweeping for repos' : ['No repos found yet', sweep].filter(Boolean).join(' · ');
    const need = NEEDS_YOU.reduce((n, s) => n + (summary[s] || 0), 0);
    const parts = [need ? `${plural(need, 'repo')} ${need === 1 ? 'needs' : 'need'} you` : 'Nothing needs you'];
    if (summary.stale) parts.push(`${summary.stale} with stale branches`);
    parts.push(`${summary.clean || 0} clean`);
    if (sweep) parts.push(sweep);
    return parts.join(' · ');
  }

  const FILE_STATUS = { M: 'modified', A: 'added', D: 'deleted', R: 'renamed', U: 'in conflict', '?': 'untracked' };
  const fileStatus = (letter) => FILE_STATUS[letter] || 'changed';

  // Why a branch counts as stale, in words.
  function staleText(branch, now) {
    if (branch.staleReason === 'merged') return 'merged';
    if (branch.staleReason === 'gone') return 'upstream gone';
    if (branch.staleReason === 'old') return `no commits for ${wholeDays(branch.lastCommit, now)} days`;
    return '';
  }

  // Where a branch stands against its upstream. A long branch tracked under the same name says
  // only the remote, so its name is not written twice in a row.
  function trackText({ upstream, ahead = 0, behind = 0, gone = false, branch = null }) {
    if (gone) return 'upstream gone';
    if (!upstream) return 'not on any remote';
    const remote = upstream.slice(0, upstream.indexOf('/'));
    const target = branch && remote && upstream === `${remote}/${branch}` && branch.length > 12 ? remote : upstream;
    const parts = [];
    if (ahead) parts.push(`${ahead} ahead`);
    if (behind) parts.push(`${behind} behind`);
    return parts.length ? `${parts.join(', ')} of ${target}` : `up to date with ${target}`;
  }

  // Push is offered only when it is a plain fast-forward of the current branch.
  function canPush(repo) {
    if (repo.error) return { ok: false, why: 'This repo could not be read' };
    if (repo.detached || !repo.branch) return { ok: false, why: 'No branch is checked out' };
    if (!repo.upstream) return { ok: false, why: `${repo.branch} has no upstream to push to` };
    if (repo.behind > 0) return { ok: false, why: `Pull first: ${repo.branch} is ${plural(repo.behind, 'commit')} behind` };
    if (!(repo.ahead > 0)) return { ok: false, why: 'Nothing to push' };
    return { ok: true, why: `Push ${plural(repo.ahead, 'commit')} to ${repo.upstream}` };
  }

  // Electron wraps errors from the main process in its own words. People need only the last part.
  function cleanError(err) {
    const text = String((err && err.message) || err || '');
    if (/No handler registered/i.test(text)) return 'This version of repo-radar cannot do that yet.';
    return text.replace(/^Error invoking remote method '[^']*': /, '').replace(/^(Error: )+/, '') || 'Something went wrong.';
  }

  // The blip under the pointer: the nearest one within reach, so small marks are easy to hit.
  function nearest(points, x, y, reach) {
    let best = null;
    let bestD = reach * reach;
    for (const p of points) {
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d <= bestD) { best = p; bestD = d; }
    }
    return best;
  }

  // Repos that started needing you since the last picture: new ones in trouble, and ones whose
  // state got more pressing. Nothing pings on the first picture, or when things calm down.
  function newProblems(before, after) {
    if (!before) return [];
    const was = new Map(before.map((r) => [r.id, STATES.indexOf(r.state)]));
    return after.filter((r) => {
      if (!NEEDS_YOU.includes(r.state)) return false;
      const old = was.get(r.id);
      return old === undefined || STATES.indexOf(r.state) < old;
    }).map((r) => r.id);
  }

  // What an empty window should say, and offer, before there is any repo to show.
  function emptyState(state) {
    if (!state || state.repos.length) return null;
    const roots = (state.settings && state.settings.roots) || [];
    if (!roots.length) {
      return { kind: 'noroots', title: 'Choose a folder to sweep',
        text: 'repo-radar has no folders to look in yet. Add the one where you keep your code.', actions: ['addRoot'] };
    }
    if (state.scanning) {
      return { kind: 'scanning', title: 'Sweeping your folders', text: 'Repos show up here as they are found.', actions: [] };
    }
    return { kind: 'norepos', title: 'No git repos found',
      text: `Nothing in ${roots.join(', ')} has a .git folder. Add another folder, or rescan if you just cloned something.`,
      actions: ['addRoot', 'rescan'] };
  }

  const api = { DAY, STATES, NEEDS_YOU, summaryLine, shortPlace, nearest, newProblems, emptyState, fileStatus, staleText, trackText, canPush, cleanError,

 STATE_TITLES, BANDS, RINGS, FILTERS, plural, age, wholeDays, summarise, hash, weight, placeBlip, spreadBlips, glow, reason,
    inFilter, filterCounts, matches };



  if (typeof module !== 'undefined') module.exports = api;
  else root.view = api;
})(globalThis);
