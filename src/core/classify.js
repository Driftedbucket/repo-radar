// One word per repo, the most pressing first. The window sorts and colours by this order.
const STATES = ['error', 'conflicted', 'uncommitted', 'unpushed', 'behind', 'stale', 'clean'];

function stateOf(report) {
  if (report.error) return 'error';
  const { staged, unstaged, untracked, conflicted } = report.changes;
  if (conflicted > 0) return 'conflicted';
  if (staged + unstaged + untracked > 0) return 'uncommitted';
  // Ahead counts too: commits another remote branch holds are still not on this branch's upstream.
  if (report.unpushed > 0 || report.ahead > 0) return 'unpushed';
  if (report.behind > 0) return 'behind';
  if (report.branches.some((b) => b.stale)) return 'stale';
  return 'clean';
}

function summarise(reports) {
  const summary = { total: reports.length };
  for (const state of STATES) summary[state] = 0;
  for (const report of reports) summary[report.state || stateOf(report)]++;
  return summary;
}

const DAY = 24 * 60 * 60 * 1000;

// The default branch is the one origin/HEAD names, else main, else master. `target` is the ref
// merges are judged against: origin's copy when known, since that is where pull requests land.
function defaultBranch({ originHead, branches }) {
  const prefix = 'refs/remotes/origin/';
  if (originHead && originHead.startsWith(prefix)) return { name: originHead.slice(prefix.length), target: originHead };
  for (const name of ['main', 'master']) {
    if (branches.some((b) => b.name === name)) return { name, target: `refs/heads/${name}` };
  }
  return { name: null, target: null };
}

// Why a branch looks finished with, or null. Merged comes first: `git branch -d` can delete it.
function staleReason(branch, { isDefault = false, now = Date.now(), staleDays = 30 } = {}) {
  if (branch.current || isDefault) return null;
  if (branch.merged) return 'merged';
  if (branch.gone) return 'gone';
  if (branch.lastCommit != null && now - branch.lastCommit > staleDays * DAY) return 'old';
  return null;
}

module.exports = { STATES, stateOf, summarise, defaultBranch, staleReason };
