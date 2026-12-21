const crypto = require('crypto');
const path = require('path');
const { createGit } = require('./git');
const { parseStatus, parseRefs, parseConfig, cleanRemote, parseRevList, countUnpushed, REF_FORMAT } = require('./parse');
const { stateOf, defaultBranch, staleReason } = require('./classify');

const idOf = (root) => crypto.createHash('sha1').update(root).digest('hex').slice(0, 12);

function blankReport(root, now) {
  return {
    id: idOf(root),
    root,
    name: path.basename(root),
    remote: null,
    branch: null,
    detached: false,
    upstream: null,
    ahead: 0,
    behind: 0,
    changes: { staged: 0, unstaged: 0, untracked: 0, conflicted: 0, files: [] },
    stashes: 0,
    branches: [],
    unpushed: 0,
    lastCommit: null,
    state: 'clean',
    error: null,
    scannedAt: now,
  };
}

// origin, else whichever remote comes first.
function remoteOf(config) {
  const url = config.get('remote.origin.url') ?? [...config.values()][0];
  return cleanRemote(url);
}

// Unpushed commits are listed up to this many. A repo whose remote was removed can have its whole
// history unpushed, and the window only needs to know it is a lot.
const MAX_UNPUSHED = 5000;

// Every commit on a local branch that no remote has. A detached HEAD counts too: commits made
// there are the easiest of all to lose.
async function unpushedCommits(git, root, { detached }) {
  const args = ['rev-list', '--parents', `--max-count=${MAX_UNPUSHED}`, '--branches'];
  if (detached) args.push('HEAD');
  return parseRevList(await git.run(root, [...args, '--not', '--remotes']));
}

// Local branches whose tip the default branch already holds. A dangling origin/HEAD is not worth
// failing the whole repo over, so a failure here means none are merged.
async function mergedInto(git, root, target) {
  try {
    const text = await git.run(root, ['for-each-ref', `--merged=${target}`, '--format=%(refname)', 'refs/heads']);
    return new Set(text.split('\n').filter(Boolean).map((ref) => ref.replace(/^refs\/heads\//, '')));
  } catch {
    return new Set();
  }
}

// Reads one repo's state. Never changes the repo, never touches the network, never throws.
async function inspectRepo(root, { git = createGit(), now = Date.now(), staleDays = 30 } = {}) {
  const report = blankReport(root, now);
  try {
    const [statusText, refsText, configText] = await Promise.all([
      git.run(root, ['status', '--porcelain=v2', '--branch', '--show-stash', '-z', '--untracked-files=normal']),
      git.run(root, ['for-each-ref', `--format=${REF_FORMAT}`, 'refs/heads', 'refs/remotes/origin/HEAD']),
      git.run(root, ['config', '-z', '--get-regexp', '^remote\\..*\\.url$'], { ok: [1] }),
    ]);
    const status = parseStatus(statusText);
    const { branches, originHead } = parseRefs(refsText);
    const main = defaultBranch({ originHead, branches });

    Object.assign(report, {
      remote: remoteOf(parseConfig(configText)),
      branch: status.branch,
      detached: status.detached,
      upstream: status.upstream,
      ahead: status.ahead,
      behind: status.behind,
      changes: status.changes,
      stashes: status.stashes,
    });
    // When every branch tracks a live upstream and is not ahead of it, each tip is on a remote and
    // so is everything under it: the rev-list can only say 0. Most repos are like this.
    const allPushed = !status.detached && branches.every((b) => b.remoteUpstream && !b.gone && b.ahead === 0);
    const needList = (status.oid !== null || branches.length > 0) && !allPushed;
    // Only branches other than the current and default ones can be merged-and-stale.
    const others = branches.some((b) => b.name !== status.branch && b.name !== main.name);
    const [parents, merged] = await Promise.all([
      needList ? unpushedCommits(git, root, status) : new Map(),
      main.target && others ? mergedInto(git, root, main.target) : new Set(),
    ]);
    report.unpushed = parents.size;
    report.branches = branches.map(({ oid, remoteUpstream, ...b }) => ({
      ...b,
      current: b.name === status.branch,
      unpushed: countUnpushed(parents, oid),
      merged: merged.has(b.name),
    }));
    for (const b of report.branches) {
      b.staleReason = staleReason(b, { isDefault: b.name === main.name, now, staleDays });
      b.stale = b.staleReason !== null;
    }
    report.branches.sort((a, b) => (b.current - a.current) || (b.lastCommit - a.lastCommit) || a.name.localeCompare(b.name));
    const dates = report.branches.map((b) => b.lastCommit).filter((d) => d != null);
    report.lastCommit = dates.length ? Math.max(...dates) : null;
    report.state = stateOf(report);
  } catch (err) {
    report.error = err.message || 'git failed';
    report.state = 'error';
  }
  return report;
}

module.exports = { inspectRepo, idOf, MAX_UNPUSHED };
