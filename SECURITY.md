# Security

## What repo-radar does with your repos

- **The scan only reads.** It runs read-only git commands with `GIT_OPTIONAL_LOCKS=0`, so it never
  writes to a repo and never takes the index lock.
- **The scan never touches the network.** Ahead and behind counts come from what your last fetch
  left behind. repo-radar never fetches on its own.
- **Only buttons change things, and only when pressed.** Fetch runs `git fetch --prune`. Push
  pushes the current branch, and only when it is ahead and not behind. Delete branch runs
  `git branch -d`, which refuses unmerged branches. Fetch and Push are the only network use, and
  they use your own git credentials.
- **The window cannot point git anywhere.** It names repos by id; the main process looks the id up
  in its own scan results before running anything.
- **Nothing leaves your machine.** No telemetry, no accounts, no update checks. Settings are kept in
  `settings.json` in the app's user-data folder.

## Reporting a problem

Report a vulnerability privately through
[GitHub's security advisories](https://github.com/Driftedbucket/repo-radar/security/advisories/new),
not in a public issue. Say what you did, what happened and which version you used. You will get a
reply within a week.
