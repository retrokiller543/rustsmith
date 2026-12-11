---
name: grant
description: Record and check scoped approvals ("you may reply on the PRs you watch this session", "push this branch whenever you need to") so matching forge commands run without asking again. Use when the user grants standing permission for comments, commits, pushes, pull requests or issues, asks what is granted, or before asking approval for a forge write.
---

# Grants

A grant is an approval the user gave once that covers many later commands this session.
The forge plugin's mod keeps them and lets the matching commands through the permission
check; everything else still asks.

## What can be granted

| Action | Targets | Commands it covers |
|---|---|---|
| `comment` | `watched`, `pull <N>`, `issue <N>` | `gh pr comment N`, `gh issue comment N`, `gh api …/pulls/N/comments/<id>/replies`, `gh api …/issues/N/comments`, `tea comment N` |
| `push` | `branch [<name>]` | `git push`, `git push [-u] <remote> <branch>` of that branch to its own name |
| `commit` | `branch [<name>]` | `git commit` on that branch with a message (`-m <msg>`, `--message=<msg>`, `-F <file>`, `-F - <<'EOF'`) and only `-a`, `-q`, `-s`; no paths |
| `open-pr` | `branch [<name>]` | `gh pr create`, `tea pulls create` from that branch |
| `create-issue` | `repo` | `gh issue create`, `tea issues create` |

The `/work` mod's `open_pr` tool honours only a `session` `open-pr` grant for its branch; it covers the push `open_pr`
makes, and a `once` grant still asks.

`watched` means every pull request the `workflow` watcher follows in this session, as its
watch file lists them when the command runs. Targets default to the current checkout's
origin and branch.

Never grantable, whatever the user says: merges, force pushes, deleting branches or
refs, closing or deleting issues and pull requests, resolving review threads, edits
through GraphQL, and pushes or commits to `main`, `master`, `develop`, `release/*` or the
default branch. Amending (`--amend`) or skipping hooks (`--no-verify`) is never covered.
Ask for these each time.

A command is covered only when it is one plain invocation: no `;`, `&&` chains (a leading
`cd <dir> &&` is fine), pipes, `$(…)`, unquoted globs or comments. A quoted heredoc as
the body is fine. Write forge commands that way so a grant can apply.

## Recording one

Only the user grants. When they say something like "go ahead and reply on the PRs you're
watching" or "push this branch whenever", call the `mcp__forge__grant` tool:

```json
{ "action": "comment", "target": "watched", "span": "session", "note": "<the user's words>" }
```

`span` is `session` (the default) or `once`. `note` quotes the user. The user confirms
the grant in a permission dialog; do not record one they did not ask for, and do not ask
for a broader one than they described. The user can also type it:

```text
/grants add comment watched
/grants add push branch
/grants add commit branch
/grants add comment pr 12 once
/grants add create-issue repo in git.example.org/team/app
```

## Using them

Before asking approval for a forge write, call `mcp__forge__grants` (or recall the
grant you recorded). If one covers the write, go ahead without asking and say which
grant you used ("posted under G1"). Still show what you posted.

Grants last for this session. `once` grants go after one use. `/grants` opens a pane
listing them, with their recent uses and a button to revoke each; `/grants revoke <id>`
or `/grants revoke all` takes them away. A revoked or missing grant means: ask.

In a `workflow` session the `/work` mod puts to the user every git command of an implementer
subagent that is not a read-only one (commit, push, stash, reset, checkout, switch, merge,
rebase and the rest), every `gh`, `tea` or `fj` command that is not a read-only one (pull
requests, issue and release writes, API writes, aliases), and any git or forge command it
cannot read, unless a grant covers it. A grant only covers a command run in the
session's repository, on the branch the grant names, from the directory the agent runs in.
On a command that would run without asking anyway, only a session grant counts; a `once`
grant is kept for one that asks.
