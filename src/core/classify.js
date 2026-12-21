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

module.exports = { STATES, stateOf, summarise };
