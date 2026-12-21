# Architecture

How a scan travels from your folders to the window. The shapes named here are defined in
[CONTRACT.md](CONTRACT.md); this page only shows how the parts connect.

```mermaid
flowchart LR
  settings[("settings.json<br/>roots, staleDays, ignore, remind")]

  subgraph core["Core: src/core, read-only"]
    discover["discover.js<br/>findRepos(roots)"]
    inspect["inspect.js<br/>inspectRepo(root)"]
    git["git.js<br/>execFile git, GIT_OPTIONAL_LOCKS=0,<br/>fsmonitor off, no ext::"]
    classify["classify.js<br/>stateOf, summarise"]
  end

  subgraph main["Main process"]
    monitor["monitor.js<br/>scan loop, 4 at a time"]
    actions["actions.js<br/>fetch, push, delete branch"]
    openers["open.js<br/>folder, editor, terminal"]
    ipc["IPC + preload<br/>window.repoRadar,<br/>own page only"]
    tray["Tray + daily reminder"]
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
  ipc -- "root of id" --> openers
  actions -- "look up id in latest scan" --> monitor
  actions -- "writing git commands" --> repos[("Your repos")]
  actions -- "rescanOne(id)" --> monitor
  git -. "reads only" .-> repos
```

## Scan path

1. **Discover.** `findRepos` walks each root up to `maxDepth` and returns every folder holding
   `.git`. It never treats the home folder itself as a repo, and skips a repo's own subfolders,
   `node_modules`, build output, dot-folders and `~/AppData` and `~/Library`. Links and junctions
   are followed, each real folder walked once.
2. **Inspect.** `inspectRepo` asks git, read-only, for config, refs, status (with the repo's own
   filter drivers switched off), unpushed commits and merged branches, and returns a `RepoReport`.
   The unpushed `rev-list` is skipped when every branch is level with a live upstream. It never
   throws; a failure becomes `error`.
3. **Classify.** `stateOf` picks the most pressing state: `error`, `conflicted`, `uncommitted`,
   `unpushed`, `behind`, `stale`, `clean`. `summarise` counts them.
4. **Monitor.** `createMonitor` inspects the known repos every minute while the window is shown
   and every five minutes from the tray, looks for new repos every ten minutes, inspects at most
   four repos at a time and publishes the `State` as results arrive, at most every 150 ms.
   Inspections are numbered, so a slow old one never overwrites a newer rescan of the same repo.
5. **Window and tray.** The preload exposes `window.repoRadar`; the window draws the radar and list,
   the tray lists the repos with work waiting, and the reminder sends at most one notification a
   day about work unpushed for over a day.

## Action path

The window sends only a repo id (and a branch name for delete). The main process answers only its
own page, finds that id in its latest scan, so git can never be pointed at an arbitrary folder,
then runs one of:

| Button | Command | Guard |
|---|---|---|
| Fetch | `git fetch --prune` | the repo has a remote |
| Push | `git push -- <remote> refs/heads/<branch>:<merge>` | re-inspected first: same branch, has an upstream, ahead and not behind |
| Delete branch | `git branch -d -- <branch>` | stale when seen and still stale now, not checked out, not the default branch; git refuses unmerged branches |
| Open folder, editor, terminal | `shell.openPath`, VS Code, a terminal, spawned without a shell | the folder still exists |

Each returns `{ ok, message }`, and after the git actions the repo is rescanned. Fetch, Push and
Delete are the only commands that write or use the network. One action per repo runs at a time.
