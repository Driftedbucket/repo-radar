# Contributing

## Who owns what

repo-radar is split into Core (finding repos and reading their state), Platform (the Electron app
around the scanner), Frontend (the window) and Release (CI, installers, docs).
[docs/CONTRACT.md](docs/CONTRACT.md) lists the paths each part owns and the shapes they share. Stay
inside your paths. If a shared shape has to change, change the contract in its own commit and tell
the others.

## Run and test

```sh
npm ci          # once
npm start       # the app, scanning your real folders
npm run demo    # the app with a pretend set of repos
npm test        # node --test, no network needed
```

Tests that need git make real repositories in a temp folder. git needs `user.name`, `user.email`
and ideally `init.defaultBranch` set; CI sets all three.

## The scanner only reads

Everything under `src/core` that runs during a scan must leave repos exactly as it found them:

- Only read-only git commands, run with `GIT_OPTIONAL_LOCKS=0` so a scan never takes the index lock
  your editor or terminal wants.
- Never `fetch`, `pull` or anything else that touches the network.
- The only commands that change anything are the Fetch, Push and Delete branch buttons, run from
  the main process after it has looked the repo up by id.

A pull request that breaks this rule is not merged, however useful it is.

## Commits

Small commits, each one working. Write the message in the imperative, in plain English, about what
the user gets rather than which file changed:

- Good: `Show stashes next to uncommitted changes`
- Not: `update inspect.js`

Explain the why in the body when it is not obvious.

## Branches and pull requests

1. Branch from `main`: `feat/...`, `fix/...`, `chore/...`, `docs/...`.
2. Open a pull request. CI runs the tests on Windows, macOS and Linux.
3. Merge with a merge commit, not squash, so the small commits stay in the history.
