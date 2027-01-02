<div align="center">

<img src="./logo.svg" alt="Auto-sweep mascot, a smiling broom with a Git branch for a handle" width="220" />

# auto-sweep

[![Build](https://img.shields.io/github/actions/workflow/status/alvis/auto-sweep/quality.yaml?branch=main&style=flat-square)](https://github.com/alvis/auto-sweep/actions/workflows/quality.yaml)
[![Node.js](https://img.shields.io/badge/node-%E2%89%A524-43853d?style=flat-square)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?style=flat-square)](https://www.typescriptlang.org/)
[![License](https://img.shields.io/github/license/alvis/auto-sweep.svg?style=flat-square)](https://github.com/alvis/auto-sweep/blob/main/LICENSE)

**Reclaim disk space when the work is done.**

_Sweep away finished Git worktrees and Jujutsu workspaces once their GitHub pull requests are settled. Keep your primary checkout, branches and bookmarks._

</div>

> 🧩 **Local by design.** `auto-sweep` belongs on your own computer, next to your repositories, and relies on the GitHub CLI login you already have.

<br/>
<div align="center">

•&emsp;✨ [Why auto-sweep?](#-why-auto-sweep)&emsp;•&emsp;💡 [Core Concept](#-core-concept)&emsp;•&emsp;🔒 [Safety First](#-safety-first)&emsp;•&emsp;🧰 [Built Around](#-built-around)&emsp;•&emsp;🔧 [Development](#-development)&emsp;•

</div>
<br/>

---

## ✨ Why auto-sweep?

### 😩 The Problem

Merging a pull request leaves the local checkout on disk. Work on a few branches in parallel and each one can hold a full dependency tree and its own build caches. Cleaning up by hand means remembering which branches have landed, which are still under review and which hold something you never pushed.

### 🧹 The Solution

GitHub knows when the work is finished, and your repository knows where its checkouts live. `auto-sweep` connects the two, so a checkout goes when its pull request is settled and stays while anything still depends on it.

---

## 💡 Core Concept

| Step         | What happens                                                                           |
| ------------ | -------------------------------------------------------------------------------------- |
| **Discover** | Find your repositories, then ask each one for the worktrees and workspaces it manages. |
| **Match**    | Connect the commit in each checkout to its pull request on GitHub.                     |
| **Decide**   | Keep the checkout unless its work, and everything stacked on it, is finished.          |
| **Sweep**    | Remove the finished directory and give the disk space back.                            |

---

## 🔒 Safety First

Removing a directory is permanent, so every decision leans towards keeping it.

- **Your choice of folders.** Only the repositories you point to are in scope.
- **Unsaved work stays.** A checkout with local changes, untracked files or unpublished commits is not finished.
- **Stacks stay together.** A closed branch is kept while another open pull request depends on it.
- **Doubt means keep.** When a check is inconclusive, the checkout stays where it is.
- **History is untouched.** Branches, bookmarks and the primary checkout are never the target.

---

## 🧰 Built Around

| Tool                                    | Role                                                |
| --------------------------------------- | --------------------------------------------------- |
| [Git](https://git-scm.com/)             | Linked worktrees                                    |
| [Jujutsu](https://github.com/jj-vcs/jj) | Secondary workspaces, colocated with Git or not     |
| [GitHub CLI](https://cli.github.com/)   | Sign-in, pull request history and repository events |
| [Node.js](https://nodejs.org/)          | Runtime, version 24 or newer                        |

---

## 🔧 Development

You’ll need [pnpm](https://pnpm.io/). Installing the dependencies also generates the tool configuration through [Presetter](https://github.com/alvis/presetter).

```bash
git clone https://github.com/alvis/auto-sweep.git
cd auto-sweep
pnpm install
```

| Command          | Purpose                    |
| ---------------- | -------------------------- |
| `pnpm build`     | Compile the source         |
| `pnpm typecheck` | Check the types            |
| `pnpm test`      | Run the unit tests         |
| `pnpm test:int`  | Run the integration tests  |
| `pnpm lint`      | Format and lint the source |

Found a problem or have an idea? [Open an issue](https://github.com/alvis/auto-sweep/issues).

---

<div align="center">

**[⭐ Star on GitHub](https://github.com/alvis/auto-sweep)**&emsp;·&emsp;**[🐛 Report an issue](https://github.com/alvis/auto-sweep/issues)**

_Built for developers who want their disk space back after the merge._

</div>

---

## 📄 License

Released under the [MIT License](https://github.com/alvis/auto-sweep/blob/main/LICENSE).
© 2026, [Alvis Tang](https://github.com/alvis).
