# Architecture

How a scan travels from your folders to the window. The shapes named here are defined in
[CONTRACT.md](CONTRACT.md); this page only shows how the parts connect.

```mermaid
flowchart LR
  settings[("settings.json<br/>roots, staleDays, ignore")]

  subgraph core["Core: src/core, read-only"]
    discover["discover.js<br/>findRepos(roots)"]
    inspect["inspect.js<br/>inspectRepo(root)"]
    git["git.js<br/>execFile git, GIT_OPTIONAL_LOCKS=0"]
    classify["classify.js<br/>stateOf, summarise"]
  end

  subgraph main["Main process"]
    monitor["monitor.js<br/>scan loop, 4 at a time"]
    actions["actions.js<br/>fetch, push, delete branch"]
    ipc["IPC + preload<br/>window.repoRadar"]
    tray["Tray"]
  end

  window["Radar window<br/>src/renderer"]

  settings --> monitor
  monitor --> discover --> inspect
  inspect <--> git
  inspect --> classify --> monitor
  monitor -- State --> ipc --> window
  monitor -- summary --> tray

  window -- "fetch / push / deleteBranch (id)" --> ipc
  ipc --> actions
  actions -- "look up id in latest scan" --> monitor
  actions -- "writing git commands" --> repos[("Your repos")]
  actions -- "rescanOne(id)" --> monitor
  git -. "reads only" .-> repos
```

## Scan path

1. **Discover.** `findRepos` walks each root up to `maxDepth` and returns every folder holding
   `.git`. It skips the home folder itself, a repo's own subfolders, `node_modules`, build output and
   dot-folders.
2. **Inspect.** `inspectRepo` asks git, read-only, for status, branches, upstreams, stashes and
   unpushed commits, and returns a `RepoReport`. It never throws; a failure becomes `error`.
3. **Classify.** `stateOf` picks the most pressing state: `error`, `conflicted`, `uncommitted`,
   `unpushed`, `behind`, `stale`, `clean`. `summarise` counts them.
4. **Monitor.** `createMonitor` runs the loop on an interval, inspects at most four repos at a time
   and publishes the `State` as results arrive.
5. **Window and tray.** The preload exposes `window.repoRadar`; the window draws the radar and list,
   the tray shows the summary.

## Action path

The window sends only a repo id (and a branch name for delete). The main process finds that id in
its latest scan, so git can never be pointed at an arbitrary folder, then runs one of:

| Button | Command | Guard |
|---|---|---|
| Fetch | `git fetch --prune` | none |
| Push | push current branch | only when ahead and not behind |
| Delete branch | `git branch -d` | git refuses unmerged branches |

Each returns `{ ok, message }` and the repo is rescanned. These are the only commands that write or
use the network.
