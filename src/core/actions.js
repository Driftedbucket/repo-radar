// The few things repo-radar does to a repo rather than only look at it. Repos are named by id and
// looked up in the monitor's own list, so the window can never point git at another folder.
const { redact } = require('./git');

const ok = (message) => ({ ok: true, message });
const fail = (message) => ({ ok: false, message });

// git's own words are the clearest, but it prints hints after the error; the error line is the one.
function gitError(err) {
  const text = redact((err && (err.stderr || err.message)) || err);
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const line = lines.find((l) => /^(fatal|error):/.test(l)) || lines[0] || 'git failed';
  return line.replace(/^(fatal|error):\s*/, '');
}

// Why a push must not happen, judged on a fresh inspection against what the user saw.
function pushRefusal(seen, now) {
  if (!now) return 'That repo is no longer in the list.';
  if (now.error) return `Could not read ${now.name}: ${now.error}`;
  if (now.detached || !now.branch) return `${now.name} is not on a branch. Check one out first.`;
  if (now.branch !== seen.branch) return `${now.name} is on ${now.branch} now, not ${seen.branch}. Have another look first.`;
  if (!now.upstream) return `${now.branch} has no upstream yet. Push it once yourself with git push -u.`;
  if (now.behind > 0) return `${now.branch} is ${now.behind} behind ${now.upstream}. Pull first.`;
  if (!(now.ahead > 0)) return `${now.branch} has nothing to push.`;
  return null;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// find(id) -> RepoReport | null, from the latest scan. refresh(id) -> fresh RepoReport | null.
// git runs network commands, so it should have a long timeout: a credential prompt may be waiting.
function createActions({ find, refresh, git }) {
  const busy = new Set();

  // As in the contract: origin/HEAD, else main and master.
  async function defaultBranches(root) {
    const head = await git.run(root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']).then((o) => o.trim(), () => '');
    return head ? [head.replace(/^origin\//, '')] : ['main', 'master'];
  }

  async function guarded(id, work) {
    const repo = find(id);
    if (!repo) return fail('That repo is no longer in the list.');
    if (busy.has(id)) return fail(`Still busy with ${repo.name}.`);
    busy.add(id);
    let result;
    try {
      result = await work(repo);
    } catch (err) {
      result = fail(gitError(err));
    }
    const fresh = await Promise.resolve(refresh(id)).catch(() => null);
    busy.delete(id);
    // A message can depend on the repo after the action, like how far behind a fetch left it.
    if (typeof result.message === 'function') result = { ...result, message: result.message(fresh) };
    return result;
  }

  return {
    fetch: (id) => guarded(id, async (repo) => {
      if (!repo.remote) return fail(`${repo.name} has no remote to fetch from.`);
      await git.run(repo.root, ['fetch', '--prune']);
      return ok((fresh) => (fresh && fresh.behind > 0
        ? `Fetched ${repo.name}. ${fresh.branch} is ${fresh.behind} behind ${fresh.upstream}.`
        : `Fetched ${repo.name}.`));
    }),

    // Only the current branch, only to its own upstream, and never a branch that is behind: a push
    // here should never need --force and never be rejected.
    push: (id) => guarded(id, async (seen) => {
      const now = await refresh(id);
      const refusal = pushRefusal(seen, now);
      if (refusal) return fail(refusal);
      const config = (key) => git.run(now.root, ['config', '--get', key]).then((out) => out.trim(), () => '');
      const remote = await config(`branch.${now.branch}.remote`);
      const merge = await config(`branch.${now.branch}.merge`);
      if (!remote || remote === '.' || !merge.startsWith('refs/heads/')) return fail(`${now.branch} has no upstream on a remote to push to.`);
      // `--` ends the options: a remote name from the repo's config can never be read as one.
      await git.run(now.root, ['push', '--', remote, `refs/heads/${now.branch}:${merge}`]);
      return ok(`Pushed ${plural(now.ahead, 'commit')} from ${now.branch} to ${now.upstream}.`);
    }),

    // git branch -d, never -D: git itself then refuses a branch whose commits are nowhere else.
    // The branch must be stale in the report the user saw and still stale now.
    deleteBranch: (id, name) => guarded(id, async (seen) => {
      const listed = (seen.branches || []).find((b) => b.name === name);
      if (!listed || !listed.stale) return fail(`${name} is not a stale branch of ${seen.name}.`);
      const now = await refresh(id);
      const branch = now && (now.branches || []).find((b) => b.name === name);
      if (!branch) return ok(`${name} is already gone.`);
      if (branch.current || now.branch === name) return fail(`${name} is checked out. Switch to another branch first.`);
      if (!branch.stale) return fail(`${name} is not stale any more.`);
      if ((await defaultBranches(now.root)).includes(name)) return fail(`${name} is the default branch.`);
      try {
        // `--`: a branch file named -D or --force made by hand is still only a name.
        await git.run(now.root, ['branch', '-d', '--', name]);
      } catch (err) {
        if (/not fully merged/.test(gitError(err))) {
          return fail(`${name} has commits that are not merged, so git kept it. Use git branch -D yourself if you are sure.`);
        }
        throw err;
      }
      return ok(`Deleted ${name}.`);
    }),
  };
}

module.exports = { createActions, gitError };
