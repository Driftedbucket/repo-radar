# Changelog

## 1.0.0 (2026-12-21)

The first release.

- Sweeps every git repo under your code folders for uncommitted work, unpushed commits, commits
  to pull and stale branches. Scans only read and never use the network.
- Counts every commit no remote has, on any local branch, in a repo with no remote, or on a
  detached HEAD.
- Calls a branch stale when it is merged, its upstream is gone, or it has had no commits for 30
  days (1 to 365, in settings), and says which.
- Shows every repo as a blip on a radar, closer to the centre the more it needs you, and pings a
  repo that starts needing you. Everything on the radar is also in the list, with filters, search
  and keyboard navigation.
- Opens a repo's folder, editor or terminal, and fetches, pushes (fast-forward only) and deletes
  stale branches (`git branch -d` only) from its details.
- Lives in the tray, and reminds you once a day about work left unpushed for over a day.
- Installers for Windows, macOS and Linux.
