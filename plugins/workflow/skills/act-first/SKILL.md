---
name: act-first
description: The lighter flow for changing code without a plan written ahead - work out the goal and done-when, make a working branch in its own worktree, build the change as you go through the implementers of workflow:orchestrate (or a small edit yourself), pass workflow:review-gate, open the pull request, watch it until it is green and merged, then clean up. Use when the change fits one pull request with no open design question ("fix the timezone bug", "add a /health endpoint"), or whenever the user says to just do it. Anything bigger, or with a design to settle, is workflow:plan-first, the default. A one- or two-line local edit needs neither flow.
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
by +>/`. It is never committed, registered or tracked. The folder is kept out of git only
once the mod has written a record, so run `git check-ignore -q .tasks/x` first and, when it
fails, add `.tasks/` to `$(git rev-parse --git-common-dir)/info/exclude`.

## Branch and worktree

Set up the branch as `workflow:orchestrate` ("Branch and worktree") says, also for a small
change. `git status --short` is clean before you start, or what is there is shown to the user.

## Build

A one- or two-line local edit you make yourself. Anything larger goes to an implementer with an
inline brief, as `workflow:orchestrate` ("Choose a tier", "Brief the agent", "Dispatch in
waves", "Act on what comes back") says, and you verify it yourself.

## Gate the result

Run `workflow:review-gate` with kind `code`, the working tree as scope, the issue if any, and
implementers as the ones who fix. On pass, walk the done-when and report: what changed
(`git status --short`), what you ran to verify and the outcome, the review result and deferred
findings.

## Pull request

Follow `workflow:orchestrate` ("Commit and open the pull request"), with `Closes` for the
issue, if any. When the caller asked to stop before the commit (as `pulls:debug-ci` does),
stop after the gate and report.

## Green, review and cleanup

After the pull request is open, start `workflow:watch-pr` on it, without asking, and keep it
running until it is merged.

## When it outgrows one pull request

If the work turns out to need a design decision, several pull requests, or more than you can
hold, stop building. Propose a plan to the user as orchestrate ("Ask the user") says; on a
yes, continue in `workflow:plan-first` with the branch you have as the plan's first branch.
