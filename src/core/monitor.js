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
// Every intervalMs the known repos are inspected again; walking the folders for new repos is the
// slow part, so that only happens every discoverMs.
function createMonitor({
  discover, inspect, summarise, getSettings, onUpdate = () => {},
  intervalMs = 60_000, discoverMs = 600_000, concurrency = 4, throttleMs = 150, now = Date.now,
}) {
  const reports = new Map(); // root -> RepoReport
  // Inspections are numbered as they start. A slow one from a scan can finish after a quicker
  // rescanOne begun later (after a push, say); the older answer must not overwrite the newer.
  let started = 0;
  const shown = new Map(); // root -> number of the inspection whose report is in `reports`
  let roots = [];
  let scanning = false;
  let progress = null;
  let lastScan = null;
  let flushTimer = null;
  let lastFlush = 0;
  let current = null; // the scan under way
  let queued = null; // one more scan asked for while one ran: { full, promise }
  let lastDiscover = null;
  let timer = null;
  let running = false;

  function flush() {
    clearTimeout(flushTimer);
    flushTimer = null;
    lastFlush = Date.now();
    // The window or tray failing to take an update must not end the scan, or the timer with it.
    try {
      onUpdate(latest());
    } catch (err) {
      console.error('repo-radar: could not publish the scan:', err.message);
    }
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

  // Inspects and keeps the report, unless an inspection started later already got there first.
  // knownOnly: a repo a full scan dropped meanwhile stays dropped.
  async function inspectAndStore(root, settings, { knownOnly = false } = {}) {
    const number = ++started;
    const report = await inspectOne(root, settings);
    if (knownOnly && !reports.has(root)) return null;
    if (number > (shown.get(root) || 0)) {
      reports.set(root, report);
      shown.set(root, number);
    }
    return reports.get(root);
  }

  // full: look for repos again too. Otherwise only the known ones are inspected.
  async function runScan(full) {
    const settings = getSettings();
    scanning = true;
    publish();
    try {
      if (full || lastDiscover === null) {
        try {
          roots = await discover(settings.roots, { ignore: settings.ignore });
          lastDiscover = now();
          const found = new Set(roots);
          for (const root of reports.keys()) {
            if (!found.has(root)) {
              reports.delete(root);
              shown.delete(root);
            }
          }
        } catch (err) {
          console.error('repo-radar: could not look for repos:', err.message);
        }
      }
      let done = 0;
      progress = { done, total: roots.length };
      publish();
      await pool(roots, concurrency, async (root) => {
        await inspectAndStore(root, settings);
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

  function start(full) {
    current = runScan(full).finally(() => { current = null; });
    return current;
  }

  // Never two scans at once: asking during one queues a single follow-up, so settings changed
  // mid-scan still take effect, and many clicks still cost one extra scan.
  function scan(full = false) {
    if (!current) return start(full);
    if (!queued) {
      queued = { full };
      queued.promise = current.then(() => {
        const { full: again } = queued;
        queued = null;
        return start(again);
      });
    }
    queued.full = queued.full || full;
    return queued.promise;
  }

  function schedule() {
    clearTimeout(timer);
    if (!running) return;
    const since = lastScan === null ? 0 : now() - lastScan;
    timer = setTimeout(tick, current ? intervalMs : Math.max(0, intervalMs - since));
    // The schedule alone never keeps a process alive: the app has its window and tray for that,
    // and a test that forgets stop() still ends.
    if (timer.unref) timer.unref();
  }

  async function tick() {
    try {
      if (!current) await scan(lastDiscover === null || now() - lastDiscover >= discoverMs);
    } catch (err) {
      console.error('repo-radar: scan failed:', err.message);
    }
    schedule();
  }

  const find = (id) => [...reports.values()].find((r) => r.id === id) || null;

  // Inspects one repo again, after an action or when asked. Resolves to its fresh report, or null
  // when the id is not in the list.
  async function rescanOne(id) {
    const known = find(id);
    if (!known) return null;
    if (!(await inspectAndStore(known.root, getSettings(), { knownOnly: true }))) return null; // a full scan dropped it meanwhile
    flush();
    return reports.get(known.root);
  }

  return {
    latest,
    find,
    rescanOne,
    rescan: () => scan(true),
    start() {
      if (running) return;
      running = true;
      tick();
    },
    stop() {
      running = false;
      clearTimeout(timer);
      clearTimeout(flushTimer);
      flushTimer = null;
    },
    // Slower while only the tray is showing. Going faster after a long pause scans at once.
    setInterval(ms) {
      intervalMs = ms;
      schedule();
    },
    // For the window regaining focus: a quick look unless one just happened.
    wake(minAgeMs = 30_000) {
      if (current || (lastScan !== null && now() - lastScan < minAgeMs)) return current || Promise.resolve();
      return scan(false);
    },
  };
}

module.exports = { createMonitor, ORDER };
