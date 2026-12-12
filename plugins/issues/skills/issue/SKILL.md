---
name: issue
description: 'Use when the person points at one existing issue (#42, owner/repo#42, an issue URL) to read, comment on, close, reopen, label, assign or link, and whenever another skill reads an issue as its source of truth. Works on GitHub (gh) or Forgejo / Gitea (tea) through one interface: reads it in full (body, comments, labels, parent, sub-issues, blockers, linked pull requests), comments on it, closes or reopens it with a reason, changes labels, assignee or milestone, and links it as blocked by or part of another. Every write needs the user''s approval of the exact change. Load before any of these.'
argument-hint: "<#N | owner/repo#N | URL> [what to do]"
---

# Issue

`forge:forge` picks the forge and its CLI; load it first. Commands below assume the
checkout's repository; outside it pass `-R owner/repo` (gh) or `-r owner/repo` (tea).
Issues here are light: a title, a body, labels, an assignee, a milestone, and links to
other issues. There is no risk field, epic type or workflow state beyond open and
closed; labels carry anything more.

## Read

Read everything before acting on an issue; comments often change what the body asks.

| Need | GitHub | Forgejo / Gitea |
|---|---|---|
| Body, labels, state, assignees | `gh issue view N --json number,title,body,state,stateReason,labels,assignees,milestone,url` | `tea issues N -f index,title,state,body,labels,assignees,milestone,url` (or `tea api repos/{owner}/{repo}/issues/N`) |
| Comments | `gh issue view N --comments` | `tea api repos/{owner}/{repo}/issues/N/comments` |
| Parent and sub-issues | `gh issue view N --json parent,subIssues,subIssuesSummary` | not native: a `Part of #P` line in the body; sub-issues are a task list in the parent's body |
| Blocked by / blocking | `gh api repos/{owner}/{repo}/issues/N/dependencies/blocked_by` | `tea api repos/{owner}/{repo}/issues/N/dependencies` and `…/N/blocks` |
| Linked pull requests | `gh issue view N --json closedByPullRequestsReferences` | search: `tea issues ls --kind pulls --keyword "#N" --state all` |

Then report at most eight lines: reference, title, state, labels, assignee, what is
asked (with the acceptance criteria if it states any), parent and sub-issues, open
blockers, linked pull requests. Name anything unclear instead of guessing it.

## Write

Never write without the user approving the exact change in this conversation: show the
command's effect and any text in full, then wait. One write per approval unless the user
approved a batch. Report each write as it lands; if one fails, stop and say what went
through. A grant recorded with `forge:grant` (when installed) that covers the action
counts as approval; say which grant you used.

| Action | GitHub | Forgejo / Gitea |
|---|---|---|
| Comment | `gh issue comment N --body-file -` | `tea comment N "<body>"` |
| Close as done | `gh issue close N --reason completed [--comment …]` | `tea issues close N` (comment first if there is a reason) |
| Close as not planned / duplicate | `gh issue close N --reason "not planned"` · `--duplicate-of M` | comment the reason, then `tea issues close N` |
| Reopen | `gh issue reopen N` | `tea issues reopen N` |
| Labels | `gh issue edit N --add-label a,b --remove-label c` | `tea issues edit N --add-labels a,b --remove-labels c` |
| Assign | `gh issue edit N --add-assignee @me` | `tea issues edit N --add-assignees <login>` |
| Milestone | `gh issue edit N --milestone "<name>"` | `tea issues edit N --milestone "<name>"` |
| Part of P | `gh issue edit N --parent P` | add `Part of #P` to N's body and `- [ ] #N` to P's task list (`tea issues edit … --description`) |
| Blocked by B | `gh issue edit N --add-blocked-by B` | `tea api -X POST repos/{owner}/{repo}/issues/N/dependencies -F index=B -f owner=<owner> -f repo=<repo>` |

- Comments are short, in the issue's language, and say only what is new: a decision, a
  question, what a pull request changed. Never paste review output or logs wholesale.
- Editing a body replaces it: read it fresh right before, change only the lines you mean
  to, and show the diff for approval.
- Never delete, lock, transfer or pin an issue, and never close one a merged pull request
  will close on its own (`forge:git`, closing lines).

## Status flows

- **Starting work:** assign it to the user and, if the repository uses one, add its
  in-progress label (look at the labels it has; never invent one). Then branch as
  `forge:git` describes, and plan with `workflow:plan-first` when it is installed.
- **Blocked:** comment what blocks it and link the blocker.
- **Done:** leave closing to the pull request's `Closes #N`; close by hand only for work
  merged into a non-default branch, or with no pull request at all.
