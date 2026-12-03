# Using Claude Code in this repository

Each person uses **their own Claude account**. There's no need to link accounts: Claude reaches the repository through the GitHub access of whoever is using it. What we share are the Claude configuration files that live inside the repo.

---

## 1. Run it on your own machine (recommended)

This is the simplest path, and the best one for the Haskell work, since the GHC WebAssembly toolchain stays installed locally.

1. Install Claude Code (terminal, desktop app, or VS Code extension): <https://code.claude.com/docs/en/quickstart.md>
2. Clone the repository as usual:
   ```bash
   git clone <repo-url>
   cd <repo-folder>
   ```
3. Run `claude` in the project folder and use `/login` with your Claude account.

Claude uses the git credentials already on your machine. Nothing needs to be installed on GitHub for this.

---

## 2. Run it in the cloud (claude.ai/code or the mobile app) — optional

For a **private** repository, cloud sessions only work if the **Claude GitHub App** is installed on the account that **owns** the repository.

### Repository owner

1. Install the Claude GitHub App: <https://github.com/apps/claude/installations/new>
2. During installation, grant it access to this repository.
3. At <https://claude.ai/code>, sign in and connect GitHub when prompted.

Installed once on the owner's account, the app works for every collaborator.

### Collaborators

- If the owner has already installed the app: go to <https://claude.ai/code>, connect GitHub, and pick the repository.
- Alternative that doesn't depend on the app: with the GitHub CLI signed in (`gh auth login`), run `/web-setup` **inside** Claude Code. Your cloud sessions can then see every repository your `gh` login can see.

> **Note:** by default, cloud sessions can only reach common package registries. Test whether the GHC WebAssembly toolchain installs there before relying on the cloud for the Haskell work.

---

## 3. Shared configuration

These files make sure everyone's Claude starts with the same project context:

| File | Commit to git? | Purpose |
| --- | --- | --- |
| `CLAUDE.md` | Yes | Project context: stack, TypeScript/Haskell split, conventions, build commands |
| `.claude/settings.json` | Yes | Team permissions and hooks |
| `.claude/skills/`, `.claude/agents/` | Yes | Shared commands and subagents |
| `.claude/settings.local.json` | **No** | Personal overrides |
| `CLAUDE.local.md` | **No** | Personal preferences |

Add to `.gitignore`:

```gitignore
.claude/settings.local.json
CLAUDE.local.md
```

Rule of thumb: what applies to the project goes in `CLAUDE.md`; personal taste goes in `CLAUDE.local.md`.

---

## 4. `@claude` in PRs and issues — optional

With GitHub Actions, you can mention `@claude` in PR and issue comments.

- Setup requires **admin access** to the repository, so the owner does it: run `claude` in the repo folder and use `/install-github-app`.
- The subscription token is tied to the account of **whoever generated it**. That means every `@claude` run on PRs counts against one person's usage limits. Agree on who provides the token before turning it on.
- Never put tokens or keys in the code: they belong in the repository's *secrets*.

---

## References

- Claude Code in the cloud (quickstart): <https://code.claude.com/docs/en/web-quickstart.md>
- The `.claude` directory and what to commit: <https://code.claude.com/docs/en/claude-directory.md>
- Claude Code GitHub Actions: <https://code.claude.com/docs/en/github-actions.md>
