const crypto = require('crypto');
const path = require('path');
const { createGit } = require('./git');
const { parseStatus, parseRefs, parseScopedConfig, cleanRemote, parseRevList, countUnpushed, REF_FORMAT } = require('./parse');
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
function remoteOf(entries) {
  const urls = new Map(entries.filter((e) => /^remote\..*\.url$/.test(e.key)).map((e) => [e.key, e.value]));
  return cleanRemote(urls.get('remote.origin.url') ?? [...urls.values()][0]);
}

// `git status` runs a filter driver's clean or process command on files whose stat data changed.
// The driver is named in .gitattributes and its command in config, so a repo handed to you with
// its own .git could run anything just by being scanned. Drivers from your own config (system,
// global, or -c on the command line, like git-lfs) are yours; any driver the repo's own config
// defines or overrides is switched off for the scan.
const CONFIG_KEYS = '^(remote\\..*\\.url|filter\\..*\\.(clean|process))$';
const TRUSTED_SCOPES = new Set(['system', 'global', 'command']);

function filterGuard(entries) {
  const drivers = new Set();
  for (const { scope, key } of entries) {
    const m = /^filter\.(.+)\.(clean|process)$/.exec(key);
    if (m && !TRUSTED_SCOPES.has(scope)) drivers.add(m[1]);
  }
  return [...drivers].flatMap((d) => ['-c', `filter.${d}.clean=`, '-c', `filter.${d}.process=`, '-c', `filter.${d}.required=false`]);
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
    const [configText, refsText] = await Promise.all([
      git.run(root, ['config', '-z', '--show-scope', '--get-regexp', CONFIG_KEYS], { ok: [1] }),
      git.run(root, ['for-each-ref', `--format=${REF_FORMAT}`, 'refs/heads', 'refs/remotes/origin/HEAD']),
    ]);
    const config = parseScopedConfig(configText);
    // Submodules are looked at only as far as the commit they are on: git would read the dirt
    // inside one by running git status there, under the submodule's own config, which the
    // guard above has not seen.
    const statusText = await git.run(root, [...filterGuard(config), 'status', '--porcelain=v2', '--branch', '--show-stash', '-z',
      '--untracked-files=normal', '--ignore-submodules=dirty']);
    const status = parseStatus(statusText);
    const { branches, originHead } = parseRefs(refsText);
    const main = defaultBranch({ originHead, branches });

    Object.assign(report, {
      remote: remoteOf(config),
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

module.exports = { inspectRepo, idOf, filterGuard, MAX_UNPUSHED };
