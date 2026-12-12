---
name: act-first
description: 'Use when the person wants a small change made now with no plan ("just fix the typo check", "add a /health endpoint", "fix the timezone bug", "just do it") and it fits one pull request with no design to settle. Makes a working branch in its own worktree, builds the change through the implementers of workflow:orchestrate, passes workflow:review-gate, opens the pull request, watches it until green, hands it to the person to review and merge, then cleans up. Bigger work, or work with a design question, is workflow:plan-first. A one- or two-line edit needs neither flow.'
argument-hint: "<what to change>"
---

# Act first

`$ARGUMENTS` is the change to make. There is no approved plan: you plan as you go and pick the
implementer for each piece as it comes up. How to drive implementers (rules, asking the user,
tiers, briefs, waves, judging reports, verifying) is `workflow:orchestrate`: read it first.

A one- or two-line local edit needs neither flow: make it directly. Use this flow only for a
change that fits one pull request with no open design question, or when the user says to just
do it. Otherwise use `workflow:plan-first`.

## Goal and done-when

State the goal and the done-when (a passing test, a command's output, an observable behaviour)
in a few lines, from the request or the issue it names (read through `issues:issue`, or
`forge:forge`). Read the rules as `workflow:orchestrate` ("Where rules come from") says. If
something is unclear and only the user can settle it, ask as orchestrate ("Ask the user") says.

You may write yourself a plan, notes or a checklist, but keep it in `.tasks/<branch, / replaced
by +>/` in the branch's worktree. It is never committed, registered or tracked. The folder is
kept out of git only once the mod has written a record, so run `git check-ignore -q .tasks/x`
first and, when it fails, add `.tasks/` to `$(git rev-parse --git-common-dir)/info/exclude`.

## Branch and worktree

Make the branch's worktree as `workflow:orchestrate` ("Branch and worktree") says: with the mod,
`mcp__workflow__work` with `action: start`, the goal, the branch and the issues; without it,
`git worktree add`. You stay in the base checkout. `git -C <worktree> status --short` is clean
before you start, or what is there is shown to the user.

## Build

A one- or two-line local edit you make yourself. Anything larger goes to an implementer with an
inline brief, as `workflow:orchestrate` ("Choose a tier", "Brief the agent", "Dispatch in
waves", "Act on what comes back") says, and you verify it yourself. When the work has to stop before
the commit or wait for approval (as `pulls:debug-ci` does), every brief says "Do not commit".

## Gate the result

Run `workflow:review-gate` with kind `code`, the whole branch against its base as scope, the issue
if any, and implementers as the ones who fix. Name the branch, its base and its worktree in the
scope: implementers may have committed part of the work. On pass, walk the done-when and report:
what changed (`git -C <worktree> diff --stat --merge-base <base>`, and `status --short` for new
files), what you ran to verify and the outcome, the review result and deferred findings.

## Pull request

Follow `workflow:orchestrate` ("Commit and open the pull request"), with `Closes` for the
issue, if any. When the caller asked to stop before the commit (as `pulls:debug-ci` does),
stop after the gate and report.

## Green, review and cleanup

After the pull request is open, start `workflow:watch-pr` on it, without asking, and keep it
running until it is merged.

**Green.** Handle every event as `workflow:watch-pr` says until the pull request is open, its CI
is green (or there is none) and no bot thread is open. Do not hand over earlier.

**Hand off.**

- **With the mod:** call `work` with `action: handoff` and the work's `branch`; always pass it, since
  the session may hold other work too. It reads the pull request from the forge and refuses, naming what is not green or
  that the worktree is not at the pull request's head. Fix that and call it again. It answers with a
  summary (pull request, the goal, findings the gate deferred) and puts it in Needs you; give the
  person that summary and say where it is. Keep watching.
- **Without it:** say the same in your reply: the pull request link, the goal, the deferred
  findings.

**Review.** The person comments. Fix and answer as `workflow:watch-pr` says: fixes and replies wait
for their yes unless a grant covers them, and what a stranger asks for always waits. If the pull request turns red again after the handoff,
fix it before asking again. You never merge: the person does.

**Cleanup.** Once it is merged:

- **With the mod:** call `work` with `action: cleanup` and the `branch`. It removes the worktree, the
  local branch and the records, and ends the entry. It stays, and is listed with the reason, when the
  worktree is dirty (untracked files count; ignored files go with the worktree), locked, has another
  branch checked out or another worktree inside it, when this session or an agent or reviewer is
  working in it, when the branch is protected, or when it holds a local commit the merged pull
  request does not. The entry stays too; solve each reason without forcing anything, and call
  `cleanup` again. A branch that GitHub rebased goes too, as long as all its commits are in the
  merged pull request, and the answer names the local commit it had.
- **Without it:** the manual steps in `workflow:watch-pr` ("When it ends").

**Give up or take over.** `action: give-up` ends the entry of work that will not be finished. It
deletes nothing: the worktree, branch and pull request stay for the person. `action: take-over`
makes the work of a session that is gone this session's; it is refused while that session may still
run. Pass the `branch` with both. Each puts a question in Needs you first: tell the person, and call
it again once they approved it there.

## When it outgrows one pull request

If the work turns out to need a design decision, several pull requests, or more than you can
hold, stop building. Propose a plan to the person as orchestrate ("Ask the user") says. On a yes,
continue in `workflow:plan-first` with this branch as the bottom branch of the plan's first stack:
the plan's `## Stacks` names it, and its base is the one you started from. With the mod, `work`
with `action: approve` takes the branch and its worktree over from this work, and the work stops
being a separate item; without it, the worktree stays as it is.
