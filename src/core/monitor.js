const crypto = require('crypto');
const path = require('path');

const ORDER = ['error', 'conflicted', 'uncommitted', 'unpushed', 'behind', 'stale', 'clean'];
const rank = (state) => (ORDER.includes(state) ? ORDER.indexOf(state) : ORDER.length);
const byStateThenName = (a, b) => rank(a.state) - rank(b.state) || a.name.localeCompare(b.name);

async function pool(items, limit, work) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await work(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

// Core's inspectRepo never throws, but an injected one might. One repo must not end the scan.
function failedReport(root, previous, err, now) {
  const base = previous || {
    id: crypto.createHash('sha1').update(root).digest('hex').slice(0, 12),
    root, name: path.basename(root), remote: null, branch: null, detached: false, upstream: null,
    ahead: 0, behind: 0, changes: { staged: 0, unstaged: 0, untracked: 0, conflicted: 0, files: [] },
    stashes: 0, branches: [], unpushed: 0, lastCommit: null,
  };
  return { ...base, state: 'error', error: (err && err.message) || String(err), scannedAt: now };
}

// Finds the repos under the roots in settings and inspects them, a few at a time. Results reach
// onUpdate as they arrive, at most once per throttleMs, so a big first scan fills in steadily.
function createMonitor({ discover, inspect, summarise, getSettings, onUpdate = () => {}, concurrency = 4, throttleMs = 150, now = Date.now }) {
  const reports = new Map(); // root -> RepoReport
  let roots = [];
  let scanning = false;
  let progress = null;
  let lastScan = null;
  let flushTimer = null;
  let lastFlush = 0;

  function flush() {
    clearTimeout(flushTimer);
    flushTimer = null;
    lastFlush = Date.now();
    onUpdate(latest());
  }

  function publish() {
    if (flushTimer) return;
    flushTimer = setTimeout(flush, Math.max(0, lastFlush + throttleMs - Date.now()));
  }

  function latest() {
    const repos = [...reports.values()].sort(byStateThenName);
    return { repos, summary: summarise(repos), scanning, progress, lastScan, settings: getSettings() };
  }

  async function inspectOne(root, settings) {
    try {
      return await inspect(root, { staleDays: settings.staleDays });
    } catch (err) {
      return failedReport(root, reports.get(root), err, now());
    }
  }

  async function scan() {
    const settings = getSettings();
    scanning = true;
    publish();
    try {
      try {
        roots = await discover(settings.roots, { ignore: settings.ignore });
        const found = new Set(roots);
        for (const root of reports.keys()) if (!found.has(root)) reports.delete(root);
      } catch (err) {
        console.error('repo-radar: could not look for repos:', err.message);
      }
      let done = 0;
      progress = { done, total: roots.length };
      publish();
      await pool(roots, concurrency, async (root) => {
        reports.set(root, await inspectOne(root, settings));
        progress = { done: ++done, total: roots.length };
        publish();
      });
    } finally {
      scanning = false;
      progress = null;
      lastScan = now();
      flush();
    }
  }

  return {
    latest,
    rescan: scan,
    stop() {
      clearTimeout(flushTimer);
      flushTimer = null;
    },
  };
}

module.exports = { createMonitor, ORDER };
