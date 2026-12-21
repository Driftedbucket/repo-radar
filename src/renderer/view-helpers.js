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

  const api = { DAY, STATES, STATE_TITLES, plural, age, wholeDays, summarise };
  if (typeof module !== 'undefined') module.exports = api;
  else root.view = api;
})(globalThis);
