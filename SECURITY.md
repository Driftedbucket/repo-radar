# Security

## What repo-radar does with your repos

- **The scan only reads.** It runs read-only git commands with `GIT_OPTIONAL_LOCKS=0`, so it never
  writes to a repo and never takes the index lock.
- **The scan never touches the network.** Ahead and behind counts come from what your last fetch
  left behind. repo-radar never fetches on its own.
- **A scanned repo cannot run its own commands.** A repo's `.git/config` can name programs for git
  to run. During a scan repo-radar switches them off:
  - Filter drivers (`filter.<name>.clean` and `.process`) defined in the repo's own config are
    emptied for `git status`. Drivers from your global or system config, like git-lfs, still run.
  - `core.fsmonitor` is pinned off on every call.
  - `protocol.ext.allow=never` on every call, so an `ext::` remote URL, which is a command, is never
    followed, not even by Fetch.
  - git runs through `execFile`, never a shell, with `GIT_TERMINAL_PROMPT=0` so it cannot wait on
    a password, and without inherited `GIT_DIR`-style variables that would point it at another repo.
- **Names stay names.** Branch and remote names are passed after `--`, so a branch called
  `--force` cannot be read as an option.
- **Credentials stay out of the window.** A user, password or token in a remote URL is removed
  before the URL is shown, and from git's error messages.
- **Only buttons change things, and only when pressed.** Fetch runs `git fetch --prune`. Push
  pushes the current branch to its upstream, and only when it is ahead and not behind. Delete runs
  `git branch -d`, which refuses unmerged branches. Push and Delete check the repo again just before
  they run.
- **The window cannot point git anywhere.** It names repos by id; the main process looks the id up
  in its own scan results before running anything. The main process answers only requests from the
  app's own page, the window cannot navigate elsewhere or open new windows, and its page runs
  sandboxed with a strict content security policy.
- **Nothing leaves your machine.** No telemetry, no accounts, no update checks. Settings are kept in
  `settings.json` in the app's user-data folder.

## Fetch and Push are git, run by you

Fetch and Push behave as if you ran `git fetch` or `git push` yourself in that repo. They use your
credentials, the repo's own `core.sshCommand` and remote settings, and its hooks, such as
`pre-push`. Those come from the repo itself, and repo-radar does not switch them off for these two.
Do not press Fetch or Push in a repo you do not trust, any more than you would run git there.

## Reporting a problem

Report a vulnerability privately through
[GitHub's security advisories](https://github.com/Driftedbucket/repo-radar/security/advisories/new),
not in a public issue. Say what you did, what happened and which version you used. You will get a
reply within a week.
