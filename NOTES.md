# Notes: decisions and why

- **Radar theme.** [agent-peek](https://github.com/Driftedbucket/agent-peek) is an aquarium and [port-peek](https://github.com/Driftedbucket/port-peek) a harbour; repo-radar is the third sibling, a radar sweeping your machine. The scene is decoration: everything in it is also in the list.
- **Stack.** Electron with plain HTML, CSS and JavaScript, no runtime dependencies, tests on Node's own runner. Same as the other two.
- **The scanner only reads.** It runs plain git commands through `execFile`, never a shell, with `GIT_OPTIONAL_LOCKS=0`. Even `git status` refreshes the index and takes `index.lock` by default, which would fight your editor or a commit you are making; with the variable set, it does not.
- **Never fetch automatically.** Fetching would need the network and your credentials, and could prompt for a password in the background. Ahead and behind are as fresh as your last fetch; the Fetch button updates them when you ask.
- **Home folder is never a repo.** A stray `.git` there would make every folder below it one big repo.
- **Actions are verified in the main process by id.** The window names a repo by id and a branch by name; the main process looks both up in its own scan, so the window can never make git run in an arbitrary folder.
- **Push only when ahead and not behind.** Then it is a fast-forward and cannot be rejected or need a merge. Anything else is left to you.
- **Delete only with `git branch -d`.** git itself refuses a branch that is not merged, so the button cannot lose work.
