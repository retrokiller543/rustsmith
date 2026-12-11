---
name: implement
description: Execute an approved workflow:plan plan (docs/plans/YYYY-MM-DD-slug/plan.md) up to, but not including, the commit - dispatch each task to the implementer of its tier (workflow:orchestrate) in dependency waves, parallel where files are disjoint; verify each task's done-when yourself and tick it; run workflow:review-gate over the full change; then hand the uncommitted result to the user. Use when asked to implement, build, execute or resume "the plan", or right after a plan is approved.
argument-hint: "[plan path]"
---

# Implement

`$ARGUMENTS` is a plan path or empty. You coordinate; implementers type the code. You
make the calls, check the work and keep the plan accurate. The run finishes with a
reviewed change sitting uncommitted in the worktree; commit, push and pull request are
the user's.

**You never:** commit, push, stash, reset or open a pull request unless the user asks
(for example by answering **Ready to ship**), and never let an implementer do so: the
`/work` mod puts every git or forge command of an implementer that is not a read-only one
to the user unless a forge grant covers it; post to the issue tracker; write code yourself (fixes go back to an
implementer); edit the approved plan beyond ticking tasks and steps, unticking a step, adding a
fix-up step line under its task, and appending `## Deviations`.

## Locate the plan

Use the given path. Without one, look in `docs/plans/` (or the project's plan folder)
for the plan whose `**Branch:**` equals `git branch --show-current`; if there is no
match or more than one, ask.

Only approved plans run. Every entry under open questions must be "None" or answered;
raise any that is not before starting.

## Check the ground

- You are on the plan's branch. If not, do not switch this checkout; move into its
  worktree as `workflow:plan` describes.
- That branch is not an integration or protected branch (`main`, `master`, `develop`,
  `release/*`, or whatever the project lists).
- `git status --short` is clean apart from what the plan accounts for. Show anything
  else to the user and ask, since it would end up mixed into the result.
- You know the project's rules and check commands (`workflow:orchestrate`), so you can
  run the checks yourself.

## Plan the waves

The work units are the steps (`T1.2`, indented under a task) and every task without
steps. Unticked units (`- [ ]`) are the work; ticked ones are finished, which makes a
rerun pick up where the last one stopped. A unit joins a wave once everything it
`depends on` is ticked, and for a step, everything its task depends on. Within a wave,
units run side by side only when their files are disjoint, otherwise in sequence. Launch
every ready unit: a wide wave of juniors is the point of a well-split plan. The closing
**Review** task is handled below, not by an implementer. With the `/work` mod,
`run_tasks` applies this rule itself.

## Run each wave

1. **With the `/work` mod** (the `mcp__workflow__run_tasks` tool exists), make one
   `run_tasks` call with the plan path and `notes` for what earlier units changed
   (deviations, renamed symbols). It starts every ready unit in the background, each with
   the agent its `tier:` names and a brief with the plan path, the unit's ID and the
   worktree, and answers at once with the agent IDs. It also lists the units it held back
   (files overlap) or that wait on a dependency; call it again once the wave is ticked.
   Pass `tasks` to start only some units. Reports arrive as background agents' reports do.
   If it refuses, for example when background agents are off, launch as below.

   Without the mod, launch one implementer per unit, the whole wave in a single message,
   choosing the agent from the unit's `tier:` (standard if absent) per
   `workflow:orchestrate`. Give it the plan path, the unit's ID (`T1.2`), the worktree's
   absolute path, and anything it needs from earlier units (deviations, renamed symbols).
2. `blocked` or `questions`: follow `workflow:orchestrate`. Decisions the plan does not
   make go to the user. Decisions an implementer reports are written under
   `## Deviations`.
3. Verify each `done` yourself: read the diff of the unit's files and of any extra ones
   reported, rerun its done-when and the project's checks for that area, and compare the
   diff with the rules it cites.
4. On a failure, relaunch the same tier with plan path, unit ID and the failure output
   verbatim. A second failure on the same point promotes a junior unit to standard;
   for other tiers, ask the user. When other units don't depend on it, leave the question
   with `mcp__workflow__ask_user` (it lands in the `/work` **Needs you** tab and notifies
   them) and carry on with those units; otherwise stop and ask.
5. On success, tick the unit in `plan.md`: with the mod, `mcp__workflow__task_done` with
   its ID (it changes only that line); without it, edit the line. Once every step of a
   task is ticked, verify the task itself: its done-when and the project's checks for its
   files. Tick it the same way when it passes (`task_done` refuses a task with unticked
   steps). When the steps don't fit together, untick the step that owns the file and
   relaunch it with the failure output, so the Tasks tab shows it running and the count
   stays honest. When no step owns the file, add a `- [ ] **T1.n — …**` line under the
   task, with tier, files and done when, run it, and record it under `## Deviations`.
6. If reality forced a different route (a wrong task, an extra file or step), append
   what changed and why to `## Deviations` and tell the user. If it touches the goal,
   the acceptance criteria or an answered question, ask before continuing.

Move on only when the whole wave is ticked.

## Gate the result

Run `workflow:review-gate` with kind `code`, the working tree as scope, the plan's
issue if any, and implementers as the ones who fix (plan path, the unit that owns the
file, and the finding verbatim). On pass, tick **Review**. On blocked, stop and report.

Then walk the acceptance criteria one by one: met (and how) or not met (and why).

## Report

- **Plan:** path, tasks ticked, deviations
- **Changed:** `git status --short`
- **Verified:** per task, the commands and outcomes
- **Acceptance criteria:** status of each
- **Review:** pass or blocked; fixed · deferred · rejected; ledger path
- **Open:** deferred findings, unanswered questions, things implementers noticed
- **Next steps** (only on request): commit as `forge:git` describes, then open the pull
  request with `mcp__workflow__open_pr` (it pushes and opens once the user approves the exact
  title and body); without the `/work` mod, `pulls:create-pr`

## Ready to ship

When the user answers **Ready to ship**: *Commit, push and open the PR*: commit exactly the
reviewed files as `forge:git` describes (named files only), then call
`mcp__workflow__open_pr` with the worktree, a Conventional Commits title, what and why, one
line per change, the plan's acceptance criteria, `Closes` for the plan's issue, and the base.
*Push and open the PR*: the same without the commit. *Commit only*: commit and stop. *Not
yet*: do nothing. Committing exactly the reviewed files keeps the gate current; any other
change needs the gate again.
