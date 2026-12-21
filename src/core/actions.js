// The few things repo-radar does to a repo rather than only look at it. Repos are named by id and
// looked up in the monitor's own list, so the window can never point git at another folder.
const ok = (message) => ({ ok: true, message });
const fail = (message) => ({ ok: false, message });

// git's own words are the clearest, but it prints hints after the error; the error line is the one.
function gitError(err) {
  const text = String((err && (err.stderr || err.message)) || err);
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const line = lines.find((l) => /^(fatal|error):/.test(l)) || lines[0] || 'git failed';
  return line.replace(/^(fatal|error):\s*/, '');
}

// find(id) -> RepoReport | null, from the latest scan. refresh(id) -> fresh RepoReport | null.
// git runs network commands, so it should have a long timeout: a credential prompt may be waiting.
function createActions({ find, refresh, git }) {
  const busy = new Set();

  async function guarded(id, work) {
    const repo = find(id);
    if (!repo) return fail('That repo is no longer in the list.');
    if (busy.has(id)) return fail(`Still busy with ${repo.name}.`);
    busy.add(id);
    try {
      return await work(repo);
    } catch (err) {
      return fail(gitError(err));
    } finally {
      busy.delete(id);
      await Promise.resolve(refresh(id)).catch(() => {});
    }
  }

  return {
    fetch: (id) => guarded(id, async (repo) => {
      if (!repo.remote) return fail(`${repo.name} has no remote to fetch from.`);
      await git.run(repo.root, ['fetch', '--prune']);
      return ok(`Fetched ${repo.name}.`);
    }),
  };
}

module.exports = { createActions, gitError };
