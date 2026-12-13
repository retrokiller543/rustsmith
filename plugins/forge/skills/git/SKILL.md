---
name: git
description: 'Use when creating a branch, writing a commit message or pull request title, committing or pushing, or checking whether work may happen on the current branch. Git conventions for personal projects: protected branches, which base to branch from and open a pull request into, branch names from a Conventional Commits type, scope and issue number, Conventional Commits messages, pull request titles and the issue-closing line, the commit identity, and safe staging. A repository''s own CLAUDE.md, AGENTS.md or CONTRIBUTING.md overrides any of it.'
---

# Git conventions

Commit messages follow [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/).
Where the repository's own instructions say otherwise, follow the repository.

## Protected branches

The default branch (`git symbolic-ref refs/remotes/origin/HEAD`; usually `master`, else
`main`), `develop`, and `release/*` are protected. Never commit on, push to, merge into,
rebase or reset them. If work started on one, create the working branch before committing.
If a commit already landed on one, stop and ask how to move it.

An epic or integration branch the user names (one that collects other pull requests) is
treated the same way unless the user says to commit on it directly.

## Base branch

Run `git fetch origin --prune` first. A branch is cut from, and its pull request goes back
into:

1. the branch the user, the issue or the plan names (an epic or release branch);
2. else the repository's documented integration branch;
3. else `origin`'s default branch.

## Branch name

`<type>/<scope>/<issue>-<slug>`, dropping the parts that do not exist:

| Case | Example |
|---|---|
| With a scope and an issue | `feat/workflow/42-watch-several-prs` |
| With a scope, no issue | `fix/forge/tea-login-by-ssh-host` |
| Neither | `chore/bump-tokio` |
| Inside an epic | `feat/<epic issue>/<issue>-<slug>`, the epic number taking the scope's place |

- **type:** a Conventional Commits type for what the branch does: `feat`, `fix`,
  `refactor`, `perf`, `test`, `docs`, `build`, `ci`, `chore`.
- **scope:** the plugin, crate, package or module mostly touched; leave it out when the
  repository is small or the change spans it.
- **slug:** a few lowercase words from the issue title or the change, dashes between, no
  filler words; the whole name at most 60 characters.
- Never a prefix naming a tool or agent (`claude/`, `ai/`, `codex/`, `copilot/`): a branch
  says what the work is, not who wrote it. Rename such a branch before pushing it.

The pattern the repository already uses (`git branch -a`, recent pull requests) wins over
this one.

## Commit message

```
<type>(<scope>)[!]: <imperative summary, at most 72 characters>

<what changed and why, wrapped at 72>

[BREAKING CHANGE: <what breaks and how to migrate>]
```

- Type from what the commit does, not from the branch prefix. Scope optional, lowercase.
- Summary in English, imperative, lowercase start, no trailing period.
- A breaking change has `!` after the type or scope and/or a `BREAKING CHANGE:` footer;
  never `BREAKING CHANGE:` as the subject.
- No issue numbers in the subject. Release tooling reads commit messages, so they stay
  changelog-quality.

## Pull request title and body

- **Title:** a Conventional Commits header for the whole change. A squash merge turns it
  into the commit on the base branch, so it must stay valid as one. The forge appends the
  pull request number itself; do not add the issue number to the title.
- **Body:** ends with one closing line per issue the pull request completes:
  `Closes #42` (another repository: `Closes owner/repo#42`). GitHub and Forgejo both close
  the issue when the pull request merges into the default branch. A pull request into an
  epic or other non-default branch does not close anything on merge: say so, and close
  those issues by hand after it merges. An issue it only touches gets `Refs #42`.

## Identity

Before the first commit in a repository this session, compare `git config user.email`
with the author of recent commits (`git log -5 --format='%ae'`) and any identity the
user or the repository names. If they differ, ask which one to use, and commit with
`git -c user.name=… -c user.email=… commit` rather than changing git config.

## Before committing

1. `git branch --show-current`: not a protected branch.
2. Read `git status`, `git diff --staged` and `git log --oneline -10`.
3. Stage named files only (`git add -- <file> …`). Never `git add -A` or `git add .`, and
   never `.env*` files, credentials, `.tasks/` or build output.
4. No `--no-verify`. Amend only commits that are not pushed. No force pushes unless the
   user asks for that push, and then only `--force-with-lease`.
5. Commit, push and open pull requests only when the user asked for it, or a
   `forge:grant` grant covers the push or pull request (say which).
