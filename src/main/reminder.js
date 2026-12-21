// Once a day at most, a nudge about commits that have sat unpushed for more than a day.
const DAY = 86_400_000;

// A branch counts when it has commits no remote has and its newest commit is over a day old.
function leftUnpushed(repos, now) {
  return repos.filter((repo) => {
    const branches = repo.branches && repo.branches.length ? repo.branches : [repo];
    return branches.some((b) => b.unpushed > 0 && b.lastCommit && now - b.lastCommit > DAY);
  });
}

function reminderFor(repos, now) {
  const waiting = leftUnpushed(repos, now);
  if (!waiting.length) return null;
  const names = waiting.slice(0, 3).map((r) => r.name).join(', ') + (waiting.length > 3 ? ` and ${waiting.length - 3} more` : '');
  return {
    title: waiting.length === 1 ? '1 repo has unpushed work' : `${waiting.length} repos have unpushed work`,
    body: `Not pushed for over a day: ${names}.`,
  };
}

// lastAt/saveLast keep the time of the last nudge across restarts, so logging in daily is not a nudge each time.
function createReminder({ show, enabled = () => true, lastAt = () => null, saveLast = () => {}, now = Date.now, everyMs = DAY }) {
  return {
    check(state) {
      if (!enabled() || state.scanning || !state.lastScan) return false;
      const last = lastAt();
      if (last && now() - last < everyMs) return false;
      const note = reminderFor(state.repos, now());
      if (!note) return false;
      saveLast(now());
      show(note);
      return true;
    },
  };
}

module.exports = { createReminder, reminderFor, leftUnpushed };
