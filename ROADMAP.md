# Roadmap

Visual Edit and the page assistant are in progress on this fork. This note is the next piece of work, not something to build until those two are finished.

## Publish to GitHub

Steve's sites live in GitHub repositories and deploy from there. The editor should let him publish without learning Git.

What the main screen should do:

1. Sign in to GitHub once.
2. Open a site he already has, or bring down one of his repositories.
3. Show the files that changed.
4. Let him write a short message.
5. One button publishes. He can send it to a preview copy first, then to the main site.
6. One button gets the latest copy from GitHub.

Words on that screen: Publish, Get the latest, Changed files, Message, Preview copy, Main site. Keep words like commit, push, pull, branch, remote, and upstream off this screen. The existing Git panel can keep those words for people who want them.

### Extend the Git extension that is already here

Do not write a second Git engine. Phoenix already ships a Git extension at `src/extensions/default/Git`.

It already does the hard parts:

- Runs Git through `src/git/Git.js`, which is the only entry point the rest of the app should call. `GitCli.js` implements clone, commit, pull, push, status, and branches.
- Lists changed files and has a commit dialog in `src/Panel.js`.
- Clones a remote address, and pulls and pushes, in `src/dialogs/Clone.js`, `Pull.js`, and `Push.js`.

What it does not do, and what the new screen has to add:

- There is no GitHub sign-in. Clone and push ask for a username and password and can store them inside the remote address (`src/dialogs/RemoteCommon.js`). That is the wrong place for a token, and it is not a one-time sign-in.
- There is no list of the signed-in user's repositories.
- Push and pull dialogs ask about remotes and strategy. That is the screen to hide behind Publish and Get the latest.
- The extension is desktop-only (`desktopOnly` in `src/extensions/default/DefaultExtensions.json`) because it needs Git installed on the computer. On Windows that means Git for Windows. The browser build at `http://localhost:8000/src` cannot publish until the desktop shell is used.

The new work is a thin screen plus a GitHub account connection:

1. Sign in once with GitHub's device login, or a personal access token. Store that secret the same way as the page-assistant key: the operating-system keychain in the desktop app, otherwise encrypted in this browser profile. Never write it into the project or into the Git remote address.
2. Ask GitHub for the user's repositories, let him pick one, then call the existing `clone` and open that folder.
3. Read changed files from the existing status command. Publish calls the existing commit and push. "Preview copy first" creates a branch with the existing branch helpers, pushes that, and offers a second step onto the main site. Get the latest calls the existing pull.
4. If Git is missing, say so in plain language and point at Git for Windows. Do not show a raw Git error as the main message.

Not started. Build this after Visual Edit and the page assistant are in place.
