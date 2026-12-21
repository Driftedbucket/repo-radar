<p align="center"><img src="assets/logo.svg" width="128" alt="repo-radar logo: a ghost peeking over a radar scope"></p>

# repo-radar

A desktop app that sweeps every git repo on your machine and tells you where work is waiting:
uncommitted changes, commits you never pushed, and branches you are done with. No more finding out
a week later that the fix only ever lived on your laptop.

Every repo is a blip on a radar. The more a repo needs you, the closer it sits to the centre.

![The radar with 26 repos, and the list grouped by what each repo needs](docs/radar.png)

It is the third sibling of [agent-peek](https://github.com/Driftedbucket/agent-peek), the aquarium
for Claude Code sessions, and [port-peek](https://github.com/Driftedbucket/port-peek), the harbour
of listening ports.

## Install

Download the file for your system from the [latest release](https://github.com/Driftedbucket/repo-radar/releases/latest).

| System | File | First start |
|---|---|---|
| Windows | `repo-radar-…-win-x64.exe` | SmartScreen warns about an unknown publisher: **More info**, then **Run anyway** |
| macOS | `repo-radar-…-mac-arm64.dmg` (Apple silicon) or `-mac-x64.dmg` (Intel) | Blocked at first: allow it in **System Settings > Privacy & Security** |
| Linux | `repo-radar-…-linux-x86_64.AppImage` | `chmod +x` the file |

Needs git 2.35 or newer on your `PATH`. The installers are not signed, which is why systems warn.
I have only used the window itself on Windows; on macOS and Linux the scanning is covered by
automated tests.

## What it does

- **Finds every repo.** It walks your code folders up to four levels deep. By default those are the
  usual places that exist on your machine: `~/source/repos`, `~/code`, `~/projects`, `~/dev`,
  `~/Documents` and `~/OneDrive/Documents`. It skips `node_modules`, build output, dot-folders, and
  the caches in `~/AppData` and `~/Library`.
- **Uncommitted work.** Staged, unstaged and untracked files, and conflicts, with the files listed.
  Stashes are shown too.
- **Unpushed commits.** Every commit on a local branch that no remote has, so a branch you never
  pushed counts, as does a repo with no remote at all and commits made on a detached HEAD.
- **Behind.** How far the current branch is behind its upstream, as of your last fetch.
- **Stale branches.** A branch that is not checked out is stale when it is merged into the default
  branch, when its upstream was deleted, or when it has had no commits for 30 days (you choose the
  number). Each one says why.
- **The radar.** One blip per repo, placed and marked by what needs it most: conflicts, then
  uncommitted work, unpushed commits, commits to pull, stale branches, clean. A repo that starts
  needing you pings. Point at a blip to name it; click it to open the repo in the list. Everything
  on the radar is also in the list, which has filters, search (`/`) and arrow-key navigation.
- **Details and actions.** Open a repo's row to see its files and a table of its branches.

  ![chat-app's details: three stale branches, merged, upstream gone and old](docs/details.png)

  | Button | What it does | Guard |
  |---|---|---|
  | Open folder, Open in editor, Terminal | Opens the repo in your file manager, VS Code (else the folder) or a terminal | The folder is checked to still be there |
  | Fetch | `git fetch --prune` | Only for a repo with a remote |
  | Push | Pushes the current branch to its upstream | Only when it is ahead and not behind, so it is always a fast-forward |
  | Delete | `git branch -d` on a stale branch, after a second press | git itself refuses a branch that is not merged |
  | Rescan | Reads the repo again now | |

- **Lives in the tray.** Close the window and the tray menu still lists each repo with work waiting.
  Once a day at most, a notification names repos with commits left unpushed for over a day; switch
  it off in the tray menu.
- **Settings.** Add or remove the folders to sweep, and set the days after which a branch goes
  stale (1 to 365).

The window rescans every minute while it is open, every five minutes from the tray, and looks for
new repos every ten minutes. **Rescan** does both at once.

## Run from source

Needs Node.js 22 or newer and git 2.35 or newer.

```sh
git clone https://github.com/Driftedbucket/repo-radar.git
cd repo-radar
npm install
npm start        # your real repos
npm run demo     # a pretend machine; nothing real is touched
npm test         # makes real repos in a temp folder
npm run dist     # installer for your system, in dist/
```

## How it works

```mermaid
flowchart LR
  subgraph MAIN["Main process"]
    discover["discover<br/>walk the folders"] --> inspect["inspect<br/>read-only git, 4 at a time"]
    inspect --> monitor["monitor<br/>every minute, 5 min in the tray"]
    monitor --> tray["tray and daily reminder"]
    actions["fetch, push, delete<br/>checked again first"] -- "rescan one" --> monitor
  end
  subgraph WIN["Window"]
    scope["radar"]
    list["list and details"]
  end
  repos[("your repos")] -. "status, branches, rev-list" .-> inspect
  monitor -- state --> scope & list
  list -- "action, by repo id" --> actions
  actions --> repos
```

More detail is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). The reasons behind the main
decisions, and the known gaps, are in [NOTES.md](NOTES.md).

## Privacy

Nothing leaves your computer. Scans only read, and never use the network: ahead and behind are as
fresh as your last fetch. Only the Fetch and Push buttons talk to a remote, when you press them. See
[SECURITY.md](SECURITY.md).

## Licence

[MIT](LICENSE). The Barlow typeface is under the [SIL Open Font License](src/renderer/fonts/OFL.txt).
