<div align="center">

<img src="./logo.svg" alt="Auto-sweep mascot, a smiling broom with a Git branch for a handle" width="220" />

# auto-sweep

[![Node.js](https://img.shields.io/badge/node-%E2%89%A524-43853d?style=flat-square)](https://nodejs.org/)
[![GitHub CLI](https://img.shields.io/badge/gh-event%20listen-24292f?style=flat-square)](https://cli.github.com/manual/gh_event_listen)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?style=flat-square)](https://www.typescriptlang.org/)
[![Last commit](https://img.shields.io/github/last-commit/alvis/auto-sweep?style=flat-square)](https://github.com/alvis/auto-sweep/commits/main/)

**Reclaim disk space when the work is done.**

_Watch GitHub pull requests and automatically remove finished Git worktrees and Jujutsu workspaces, including their ignored files. Keep your primary checkout, branches and bookmarks._

</div>

> 🧩 `auto-sweep` runs on your computer and uses your existing GitHub CLI login. Each event triggers a fresh check of the affected repository and its local checkouts.

<br/>
<div align="center">

•&emsp;🧹 [Cleanup Rules](#-cleanup-rules)&emsp;•&emsp;🔐 [Authentication](#-authentication)&emsp;•&emsp;👀 [Watch mode](#-watch-mode)&emsp;•&emsp;🤖 [Service](#-background-service)&emsp;•&emsp;📖 [Usage](#-usage)&emsp;•

</div>
<br/>

---

## ⚡ Quick Start

**1. Install the CLI.** You’ll need Node.js 24+, Git and a [GitHub CLI](https://cli.github.com/) version that supports `gh event listen`. For Jujutsu workspaces, install jj 0.48 or newer.

```bash
npm install --global auto-sweep
auto-sweep --help
```

**2. Check your GitHub login.** If the check fails, run `gh auth login --hostname github.com` and follow the prompts.

```bash
gh auth status --hostname github.com
```

**3. Choose your repositories and preview cleanup.** From a repository or a folder containing repositories, run the following commands.

```bash
auto-sweep init .
auto-sweep clean --dry-run
```

To watch multiple folders, use `auto-sweep init ~/code ~/work` with your own paths. Each `init` replaces the saved list.

The preview lists each finished checkout under its repository, with the reason it qualifies. Review every path. `Nothing to remove` means nothing currently qualifies. To explore the live dashboard without deleting anything, run `auto-sweep watch --dry-run` and press **q** to exit.

**4. Start automatic cleanup** when you’re comfortable with the preview.

> [!WARNING]
> Auto-sweep protects non-ignored untracked files, including files that jj skips because of size or tracking settings. It checks staged Git changes in colocated jj workspaces and verifies files marked `assume-unchanged` or `skip-worktree`. If a check is inconclusive, the checkout stays in place.
>
> **Removal is permanent.** The entire checkout goes, including ignored files such as `.env`, dependency directories and build caches. A repository can register checkouts **outside** the folders you configured. A clean checkout open in another terminal can still be removed.

```bash
auto-sweep watch
```

Use **1** for checkouts, **2** for activity and **3** for the service. Press **q** to stop the foreground watcher or detach from an existing service.

---

## ✨ Why auto-sweep?

### 😩 The Problem

Merging a pull request leaves the local checkout on disk. A few parallel branches can each hold a full dependency tree. With stacked pull requests, closing one branch can leave another branch depending on it.

### 💡 The Solution

`auto-sweep` asks Git and jj where the checkouts live, connects their tips to GitHub pull requests and waits for the related work to finish. A preview shows which directories qualify before anything is deleted.

---

## 🚀 Key Features

| Feature          | What it gives you                                                       |
| ---------------- | ----------------------------------------------------------------------- |
| Explicit roots   | Choose one or more folders. No default scan location.                   |
| Live updates     | React to pull request state and head changes through `gh event listen`. |
| Periodic checks  | Discover new repositories and catch missed events every five minutes.   |
| Stack awareness  | Keep a closed parent while a related pull request remains open.         |
| Local safeguards | Check the origin, checkout identity and tip again before removal.       |

---

## 🧰 Support Matrix

| Checkout                       | Discovery | Removal | Local tip                                                                 |
| ------------------------------ | --------- | ------- | ------------------------------------------------------------------------- |
| Git linked worktree            | ✅        | ✅      | Checked-out commit                                                        |
| jj secondary workspace         | ✅        | ✅      | Single parent of an empty, conflict-free working copy with no description |
| Colocated Git and jj workspace | ✅        | ✅      | jj owns removal so the directory is handled once                          |
| Primary checkout               | ✅        | ❌      | Protected                                                                 |

GitHub.com origins over HTTPS and SSH are supported. The watcher skips local repositories without an `origin` remote. GitHub Enterprise Server and GHE.com do not provide the required event stream.

---

## 💡 Core Concept

The folders you configure identify **repositories**. Each repository's own registry identifies **checkouts**. For example, a repository at `~/code/app` can register a worktree at `~/scratch/app-fix`. Configuring `~/code` brings both into scope.

Discovery stops at each repository boundary and skips directory symlinks and `node_modules`. Include the primary repository in your scan roots. Linked worktrees and workspaces are discovered through their owner. List a nested repository separately if you want it included.

---

## 🧹 Cleanup Rules

| Situation                                                                                         | Decision                                                                                                                             |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| A pull request merged into the default branch                                                     | Accept an exact match to its original head, including squash and rebase merges.                                                      |
| A tip has no matching request                                                                     | Ask GitHub whether the default branch contains the commit.                                                                           |
| A pull request closed without merging                                                             | Require the exact head and a complete stack with a unique path to the default branch. All related requests must be closed or merged. |
| A related request remains open                                                                    | Keep the checkout.                                                                                                                   |
| The checkout is locked, dirty, inside a Git operation or contains the watcher's working directory | Keep the checkout.                                                                                                                   |
| A check fails                                                                                     | Report the error and leave the affected checkout in place.                                                                           |

A stale jj working copy, broken checkout metadata or a GitHub comparison that returns 404 keeps that checkout protected. Other checkouts in the same repository can still be assessed. Auto-sweep never repairs or updates stale workspaces. A stale primary checkout does not block removal of its finished workspaces, and its files stay as they are. Select a checkout and press Enter to see the reason and full path.

Removal has no time limit, because stopping it partway would leave an incomplete checkout. Ctrl+C and stopping the systemd service let a removal in progress finish first. Other removals wait until it finishes, then check GitHub again if their information is more than 10 seconds old.

For a stack where `feature-b` targets `feature-a` and `feature-a` targets `main`, closing the request for `feature-a` leaves both checkouts in place while `feature-b` stays open. An unrelated request targeting `main` does not block the stack.

---

## 🧾 Prerequisites

- **Node.js 24+** with npm. Only contributors building from source need pnpm.
- **Git** with worktree support.
- **GitHub CLI** with `gh event listen`, tested with 2.108.0.
- **Jujutsu** for jj repositories, tested with 0.48.0. The CLI uses workspace roots from `jj workspace list` and needs `jj workspace remove`.

The CLI and worker have been exercised on macOS with disposable repositories. Registration tests use stand-ins for native managers. Live login and restart behavior still needs validation on each OS.

---

## 🔑 Environment Variables

| Variable          | Purpose                                                                               |
| ----------------- | ------------------------------------------------------------------------------------- |
| `XDG_CONFIG_HOME` | Parent directory of `auto-sweep/roots.json`. Defaults to `~/.config`.                 |
| `GH_CONFIG_DIR`   | Optional path to the GitHub CLI account configuration.                                |
| `GH_TOKEN`        | Optional credential read by GitHub CLI. Local users can sign in with `gh auth login`. |

Set variables in your shell. The CLI does not load dotenv files. See [.env.example](.env.example).

---

## 🔐 Authentication

```bash
gh auth login --hostname github.com
gh auth status --hostname github.com
```

Use an account that can read the repositories you manage. GitHub CLI handles credentials and event subscriptions. The saved configuration contains only the absolute paths you chose.

---

## 👀 Watch Mode

`auto-sweep watch` opens an [Ink](https://github.com/vadimdemedes/ink) dashboard when stdin and stdout are terminals. The header shows **AUTO REMOVE**, **DRY RUN** or **VIEW ONLY** and the current scan status.

Checkouts are grouped by repository. The most recently updated pull request anywhere in a stack sets the order of both repositories and checkouts within each repository. This includes related PRs without a local checkout. Entries with no known update appear last. Press Enter to see the full path, revision and latest related PR update.

| Key                    | Action                                                                                          |
| ---------------------- | ----------------------------------------------------------------------------------------------- |
| `1`, `2`, `3`          | Switch between Checkouts, Activity and Service                                                  |
| `↑` / `↓` or `k` / `j` | Move through checkouts or Activity                                                              |
| `Enter`, `Esc`         | Inspect a checkout or full Activity entry, or return to the list                                |
| `g`                    | Group by outcome or repository                                                                  |
| `f`                    | Cycle through available decisions, starting with removal candidates in dry runs                 |
| `/`                    | Search by repository, checkout, tool or `#PR`. Enter applies the search and Esc clears filters. |
| `p`                    | Pause new removals or resume with a fresh scan. A removal already started can finish.           |
| `r`                    | Request another scan                                                                            |
| `?`                    | Toggle help                                                                                     |
| `q`, `Ctrl+C`          | Stop the foreground watcher or detach from the service                                          |

### How refreshes work

When a stream connects or reconnects, the watcher reads that PR again to catch changes during the gap. An unchanged PR needs no further scan. Events arriving together for one repository share a refresh. Other repositories keep their rows and listeners.

Every five minutes, an idle watcher checks all configured folders. It asks GitHub for the default branch tip, push time, PR count and most recently updated PR. When these match, it can reuse in-memory history and comparisons for up to 30 minutes. If the GraphQL check is unavailable, it uses the REST API. Press `r` to reload everything immediately.

A cached match can never authorize removal on its own. The watcher verifies it against fresh GitHub data and checks the local checkout again. Removals run one at a time.

### JSONL output

Redirecting stdin or stdout automatically selects newline-delimited JSON. Use `--jsonl` to request the same format in a terminal. In a terminal, `auto-sweep clean` prints a text report.

```bash
auto-sweep clean --dry-run --jsonl
auto-sweep watch --dry-run | jq 'select(.event == "checkout.would_remove")'
```

Each line is one JSON object. Version 1 includes a UTC timestamp, session sequence number and event name. For example, an empty scan produces this summary.

```json
{
  "event": "scan.finished",
  "repos": 0,
  "streams": 0,
  "remaining": 0,
  "errors": 0,
  "removed": 0,
  "v": 1,
  "sequence": 2,
  "at": "2026-12-29T14:36:02.000Z"
}
```

The initial scan reports every observed checkout. Subsequent scans emit changes (`checkout.kept`, `checkout.would_remove`, `checkout.removed`, `checkout.gone`), errors and a `scan.finished` heartbeat. A checkout that disappears from inventory is marked gone. Only a confirmed removal by this watcher is marked removed. Logs can contain private repository names and absolute paths.

---

## 🤖 Background Service

Sign in using `gh auth login`, configure roots and stop any foreground watcher first. Install from a stable location. Registration records executable paths and checks GitHub CLI login without relying on shell token variables.

```bash
auto-sweep service install --dry-run
auto-sweep service status
auto-sweep service logs
auto-sweep watch
```

With the service running, an interactive watcher attaches read-only. Pause and rescan are disabled. Quitting leaves the service running. A missing heartbeat marks the display stale. Only one watcher can hold the per-user loopback lock. A conflicting process causes a non-interactive scan to exit with an error.

| Platform | Starts at sign-in using                                               |
| -------- | --------------------------------------------------------------------- |
| Linux    | systemd user unit `auto-sweep.service`                                |
| macOS    | launchd LaunchAgent `com.github.alvis.auto-sweep`                     |
| Windows  | Task Scheduler logon task for the current user via Windows PowerShell |

`service logs` prints the latest 100 events from the most recent session in JSONL. The private service settings and status snapshot live beside `roots.json`. Use the same configuration directory for all commands. Restart after changing roots. Reinstall after moving the CLI or its tools.

```bash
auto-sweep service stop
auto-sweep service start
auto-sweep service restart
auto-sweep service uninstall
```

Uninstall preserves your configured roots. To switch from preview to **permanent removal**, uninstall the preview registration and run `auto-sweep service install` without `--dry-run`. This starts cleanup immediately, including ignored files.

---

## 📖 Usage

### Example: Preview a new set of repositories

Each `init` replaces the previous list. Include every folder you want to keep watching.

```bash
auto-sweep init ~/code ~/clients/project
auto-sweep watch --dry-run
```

### Example: Keep a worktree for later

Lock a Git worktree from its primary repository before starting the watcher. Unlock it when it can be swept again.

```bash
git worktree lock ../release-check
auto-sweep clean
git worktree unlock ../release-check
```

### Example: Run a single cleanup

Preview the candidates, then run a fresh scan with removal enabled.

```bash
auto-sweep clean --dry-run
auto-sweep clean
```

---

## 📚 CLI Reference

| Command or flag                             | Effect                                                                                    |
| ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `auto-sweep init <path> [paths...]`         | Validate and save one or more directories.                                                |
| `auto-sweep clean`                          | Scan once, remove finished checkouts and exit. A failed check sets a nonzero exit status. |
| `auto-sweep watch`                          | Scan immediately and keep listening.                                                      |
| `--dry-run`                                 | Print eligible paths without removing them. jj may still snapshot working-copy changes.   |
| `--help`                                    | Show help for the application or a command.                                               |
| `--jsonl`                                   | Force structured watch events on stdout.                                                  |
| `auto-sweep service install [--dry-run]`    | Register and start a per-user watcher.                                                    |
| `auto-sweep service start / stop / restart` | Control the login job.                                                                    |
| `auto-sweep service status / logs`          | Read current state or recent JSONL history.                                               |
| `auto-sweep service uninstall`              | Stop and unregister the job.                                                              |

---

## 🔧 Maintenance

Run one watcher per set of roots. GitHub streams are per pull request and do not replay missed events. Scans fetch all pages of pull request history, so large repositories can consume significant API quota. If a comparison fails for an unpublished tip, the checkout stays in place.

For development, `pnpm install` also generates the Presetter configuration files. Run `pnpm lint`, `pnpm typecheck` and `pnpm test` to check changes. `pnpm test:int` checks each part against real repositories and public GitHub data, so it needs Git, jj and a signed-in `gh`. `pnpm test:e2e` builds and packs the CLI, then runs it against disposable Git and jj repositories with simulated GitHub responses. It needs macOS or Linux, and in CI it only runs on request.

---

<div align="center">

**[⭐ Star on GitHub](https://github.com/alvis/auto-sweep)**&emsp;·&emsp;**[🐛 Report an issue](https://github.com/alvis/auto-sweep/issues)**&emsp;·&emsp;**[📖 Documentation](https://github.com/alvis/auto-sweep#readme)**

_Built for developers who want their disk space back after the merge._

</div>

---

## 📄 License

Released under the [MIT License](https://github.com/alvis/auto-sweep/blob/main/LICENSE).
© 2026, [Alvis Tang](https://github.com/alvis).

[![License](https://img.shields.io/github/license/alvis/auto-sweep.svg?style=flat-square)](https://github.com/alvis/auto-sweep/blob/main/LICENSE)
