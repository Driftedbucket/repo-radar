# Contract between the parts

repo-radar is built by several people at once. This file fixes the shapes they share, so each part
can be written and tested against it alone. Change it in its own commit, and tell the others.

## Layout and owners

| Path | Owner | What |
|---|---|---|
| `src/core/discover.js`, `git.js`, `parse.js`, `inspect.js`, `classify.js` | Core | Finding repos and reading their state |
| `src/core/monitor.js`, `settings.js`, `actions.js`, `src/main/*`, `assets/*`, `scripts/*` | Platform | The app around the scanner |
| `src/renderer/*`, `src/core/demo.js` | Frontend | The window |
| `.github/*`, `README.md`, `CHANGELOG.md`, `NOTES.md`, `SECURITY.md`, `CONTRIBUTING.md`, `docs/*` | Release | CI, installers, docs |

Plain CommonJS, no runtime dependencies, tests on `node --test` in `tests/`. Tests that need git
make real repositories in a temp folder; git is on every CI machine.

## Core

```js
const { findRepos } = require('./discover');
await findRepos(roots, { maxDepth = 4, ignore = [] })   // -> string[] of absolute repo roots, sorted

const { createGit } = require('./git');
const git = createGit({ timeoutMs = 15_000 });            // git.run(cwd, args) -> Promise<stdout>
// execFile('git', args), never a shell. Env: GIT_OPTIONAL_LOCKS=0 (a scan must never take the
// index lock), GIT_TERMINAL_PROMPT=0, LC_ALL=C, GIT_CEILING_DIRECTORIES at the repo's parent, and
// no inherited GIT_DIR-style variables. Every call gets -c core.fsmonitor=false and
// -c protocol.ext.allow=never. git.run(cwd, args, { ok: [1] }) treats those exit codes as answers.
// inspectRepo also empties filter drivers the repo's own config defines, for `git status`.

const { inspectRepo } = require('./inspect');
await inspectRepo(root, { git, now = Date.now(), staleDays = 30 })  // -> RepoReport, never throws

const { stateOf, summarise } = require('./classify');
```

A folder is a repo when it holds `.git` (a folder, or a file for worktrees and submodules). The
home folder itself is never a repo, and the walk does not go into a repo's own subfolders, nor into
`node_modules`, `vendor`, `.venv`, `venv`, `dist`, `build`, `target`, or any folder starting with `.`,
nor into the home folder's own `AppData` (Windows) and `Library` (macOS), where tools keep caches
that are git repos.

### RepoReport

```js
{
  id: 'a1b2c3d4e5f6',          // first 12 hex of sha1(root): stable between runs
  root: 'C:\\Users\\me\\code\\shop',
  name: 'shop',                // folder name
  remote: 'github.com/me/shop' | null,   // origin, else the first remote; credentials and scheme removed
  branch: 'main' | null,       // null when detached
  detached: false,
  upstream: 'origin/main' | null,
  ahead: 0, behind: 0,         // current branch against its upstream
  changes: {
    staged: 0, unstaged: 0, untracked: 0, conflicted: 0,
    files: [{ path: 'src/app.js', status: 'M' }],   // at most 50; status M A D R U ?
  },
  stashes: 0,
  branches: [Branch],          // local branches, current first, then newest first
  unpushed: 0,                 // commits on local branches (or a detached HEAD) that no remote has
  lastCommit: 1734567890000 | null,   // ms, newest commit on any local branch
  state: 'uncommitted',        // see below
  error: null | 'not a git repository' | ...,
  scannedAt: 1734567890000,
}
```

### Branch

```js
{
  name: 'feat/cart',
  current: false,
  lastCommit: 1734567890000,   // ms
  upstream: 'origin/feat/cart' | null,
  gone: false,                 // had an upstream that was deleted
  ahead: 0, behind: 0,         // against upstream; 0 when there is none
  unpushed: 3,                 // commits no remote has
  merged: false,               // merged into the default branch
  stale: true,
  staleReason: 'merged' | 'gone' | 'old' | null,
}
```

A branch is stale when it is not current and is merged into the default branch, or its upstream is
gone, or its last commit is older than `staleDays`. The default branch is `origin/HEAD`, else
`main`, else `master`, and is never stale.

### state

One word per repo, the most pressing that applies, in this order:
`error`, `conflicted`, `uncommitted`, `unpushed`, `behind`, `stale`, `clean`.
`unpushed` includes a repo with commits and no remote at all.

`summarise(reports)` -> `{ total, conflicted, uncommitted, unpushed, behind, stale, clean, error }`,
each the number of repos in that state.

## Platform

`createMonitor({ discover, inspect, summarise, getSettings, onUpdate, intervalMs = 60_000, discoverMs = 600_000, concurrency = 4 })`
runs `discover(settings.roots, { ignore })` at most every `discoverMs`, inspects the known repos
every `intervalMs`, at most `concurrency` at a time, and calls `onUpdate()` as results arrive.
Inspections are numbered as they start, and an older one never overwrites a newer. `latest()`
returns the **State** below, without the fields the main process adds. `find(id)`, `rescan()`
(looks for repos again too), `rescanOne(id)` (-> fresh RepoReport | null), `setInterval(ms)`,
`wake(minAgeMs)` (a quick scan unless one just happened), `start()`, `stop()`.

Settings live in `userData/settings.json`:
`{ roots: string[], staleDays: 30, ignore: string[], remind: true }` (`remind`: the daily notification about work unpushed for over a day, switched from the tray). Default roots are the usual code folders
that exist: `~/source/repos`, `~/code`, `~/projects`, `~/dev`, `~/Documents`, `~/OneDrive/Documents`.

### State (what the window gets)

```js
{
  repos: [RepoReport],         // sorted by state order above, then name
  summary: { total, conflicted, uncommitted, unpushed, behind, stale, clean, error },
  scanning: true,              // a scan is under way
  progress: { done: 3, total: 40 } | null,
  lastScan: 1734567890000 | null,
  settings: { roots, staleDays, ignore, remind },
  demo: false,                 // added by the main process, as are platform and home
  platform: 'win32',
  home: 'C:\\Users\\me',          // so the window can show folders from ~
}
```

### Window API (preload, `window.repoRadar`)

Repos and branches are named by id and name only; the main process looks them up in its own list,
so the window can never make git run in an arbitrary folder.

```js
getState()                        // -> State
onState(cb)                       // -> unsubscribe
rescan()                          // whole scan
rescanOne(id)
openFolder(id)
openEditor(id)                    // VS Code when installed, else the folder
openTerminal(id)
fetch(id)                         // git fetch --prune            -> Result
push(id)                          // current branch only, only when ahead and not behind -> Result
deleteBranch(id, branch)          // git branch -d, so never an unmerged one -> Result
addRoot()                         // folder picker -> settings
removeRoot(path)                  // -> settings
setStaleDays(days)                // -> settings
```

`Result` is `{ ok: true, message }` or `{ ok: false, message }`; the repo is rescanned afterwards.
