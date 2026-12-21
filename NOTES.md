# Notes: decisions and why

- **Radar theme.** [agent-peek](https://github.com/Driftedbucket/agent-peek) is an aquarium and [port-peek](https://github.com/Driftedbucket/port-peek) a harbour; repo-radar is the third sibling, a radar sweeping your machine. The scene is decoration: everything in it is also in the list.
- **Stack.** Electron with plain HTML, CSS and JavaScript, no runtime dependencies, tests on Node's own runner. Same as the other two.
- **The scanner only reads.** It runs plain git commands through `execFile`, never a shell, with `GIT_OPTIONAL_LOCKS=0`. Even `git status` refreshes the index and takes `index.lock` by default, which would fight your editor or a commit you are making; with the variable set, it does not.
- **Never fetch automatically.** Fetching would need the network and your credentials, and could prompt for a password in the background. Ahead and behind are as fresh as your last fetch; the Fetch button updates them when you ask.
- **Home folder is never a repo.** A stray `.git` there would make every folder below it one big repo.
- **Actions are verified in the main process by id.** The window names a repo by id and a branch by name; the main process looks both up in its own scan, so the window can never make git run in an arbitrary folder.
- **Push only when ahead and not behind.** Then it is a fast-forward and cannot be rejected or need a merge. Anything else is left to you.
- **Delete only with `git branch -d`.** git itself refuses a branch that is not merged, so the button cannot lose work.
- **A newer look at a repo always wins.** Inspections are numbered as they start. A slow one from a full scan can finish after a quick rescan of the same repo started later, after a push say; the older answer is then dropped instead of overwriting the newer.
- **A scanned repo's own filter drivers are off.** `git status` runs a filter's clean command on files whose timestamps changed, and a repo's `.git/config` can name any command there. Drivers the repo's own config defines are emptied for the scan; drivers from your global or system config, like git-lfs, still run. `core.fsmonitor` is pinned off and `protocol.ext.allow=never` set for the same reason.
- **`~/AppData` and `~/Library` are skipped.** Editors, package managers and settings sync keep caches there as git repos. None of them is your work, and they filled the list.
- **The unpushed walk is skipped when it can only say 0.** When every local branch tracks a live remote upstream and is not ahead of it, each tip is on a remote and so is everything under it. Most repos are like that, so most scans skip the `rev-list`.
- **The sweep rests when you look away.** A turning scope costs a share of a core. It stops when the window is hidden, and 3 seconds after the window loses focus; the blips stay lit and still. The delay keeps an alt-tab past it from making it stutter.
- **Blips spread the same way every time.** A blip's angle comes from a hash of the repo's id, and crowded blips are pushed apart in id order, so a repo keeps its place on the scope between scans and restarts.

## Known gaps

- **Unpushed counts stop at 5000.** A repo whose remote was removed can have its whole history unpushed; the window only needs to know it is a lot.
- **Submodules are not scanned on their own.** The walk stops at a repo's root, and `git status` is run with `--ignore-submodules=dirty`, because reading the dirt inside a submodule would run git under the submodule's config, which the filter guard has not seen. Uncommitted work inside a submodule is not reported; a submodule moved to another commit is.
- **Needs git 2.35 or newer**, for `git status --show-stash`. The filter guard's `git config --show-scope` needs 2.26. With an older git every repo shows as unreadable.
- **OneDrive placeholders can be downloaded.** The walk only lists folders, but `git status` reads a file whose index entry is stale to compare it, and in a OneDrive folder that can fetch a cloud-only file.
- **A branch made from main and never committed to counts as stale.** Its tip is in main, so it is merged. Delete would remove only the name.
- **A file under a repo-defined filter may show as changed.** With the repo's own filter driver switched off, git compares the raw file and can see a difference the filter would have hidden. Your global drivers, like git-lfs, are not affected.
- **The window has only been used on Windows.** On macOS and Linux the scanner, actions and openers are covered by the CI tests, not by daily use.
