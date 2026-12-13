---
name: plan-first
description: The default flow for changing code, from idea to cleanup - read the issue, the code and the rules, write an implementation plan (docs/plans/YYYY-MM-DD-slug/plan.md) and get the user's approval, build it in dependency waves through the implementers of workflow:orchestrate, pass workflow:review-gate, open the pull request, watch it until it is green and merged, then clean up. Start from a GitHub or Forgejo issue (#42, owner/repo#42, an issue URL) or a free-form description. Use for any request to plan, spec, design, implement, build, execute or resume a change or "the plan", unless the change fits one pull request with nothing to design or the user says to just do it - that is workflow:act-first.
argument-hint: "<issue | description | plan path>"
---

# Plan first

`$ARGUMENTS` is an issue reference, a description or the path of a plan. A plan is written and
approved before any code. With a plan path, or when asked to build or resume a plan that
exists (also with no argument), start at "Locate the plan and check the ground"; a plan not
yet approved goes to "Get approval" first. With an issue or a description, start at
"Understand the request". You coordinate; implementers type the code. How to drive them (rules,
asking the user, tiers, briefs, waves, judging reports, verifying) is `workflow:orchestrate`:
read it first, and apply it wherever this skill says "dispatch" or "ask".

The flow: understand, plan, approval, build in waves, gate, pull requests, green, the person's
review, cleanup. A plan has three layers: **what** (goal and acceptance criteria), **how**
(approach, checked against the rules) and **pieces** (tasks sized for one implementer each).

**You never:** write code yourself (fixes go back to an implementer); post to the issue
tracker; edit the approved plan beyond ticking tasks and steps, unticking a step, adding a
fix-up step line under its task, and appending `## Deviations`. The limits on commit, push
and pull requests are in `workflow:orchestrate`.

## Understand the request

With an issue, read it completely through `issues:issue` (or `forge:forge` when the `issues`
plugin is not installed): body, comments, linked, parent and sub-issues. Its acceptance
criteria become the plan's.

With a description, take it as stated and ask once whether an issue exists; having none is
fine.

Collect everything unclear - goal, scope, behaviour that has to be chosen - and ask it all
together, as `workflow:orchestrate` ("Ask the user") says, before going deeper. Gaps in the
spec are filled by the user, not by assumption.

## Gather the rules

Read the rule sources listed in `workflow:orchestrate` ("Where rules come from"), including
nested instruction files under the directories the change will touch. Keep a list of the rules
this change could run into.

## Study the code

Read what will change and the nearest existing examples of the same kind of thing. Refer to
actual files, functions and patterns, and plan to reuse them rather than inventing new ones.
Every assumption the plan depends on gets checked against the code. If part of the change lives
in a repository you cannot read, say so and park it under open questions or in its own plan.

## Pick the branch and checkout

Each plan is tied to one branch. Set it up as `workflow:orchestrate` ("Branch and worktree")
says, and be inside the worktree before writing the plan, so the file is committed on the
branch it describes.

## Write the plan

Write `docs/plans/YYYY-MM-DD-slug/plan.md` as `references/plan-format.md` describes: the file
layout, what the `/work` sidebar reads from it, and the rules for cutting tasks. Read it when
you write or change a plan.

## Get approval

Present the path, the goal, the tasks and the open questions, and iterate until the user
approves. Nothing is built before that. A plan already approved in plan mode just needs saving
here unchanged.

## Locate the plan and check the ground

Use the given path. Without one, look in `docs/plans/` (or the project's plan folder) for the
plan whose `**Branch:**` equals `git branch --show-current`; if there is no match or more than
one, ask.

Only approved plans run. Every entry under open questions must be "None" or answered; raise
any that is not before starting. Then check:

- You are on the plan's branch. If not, do not switch this checkout; move into its worktree as
  "Pick the branch and checkout" describes.
- `git status --short` is clean apart from what the plan accounts for. Show anything else to the
  user and ask, since it would end up mixed into the result.
- You know the project's rules and check commands, so you can run the checks yourself.

## Build in waves

Unticked units (`- [ ]`) are the work; ticked ones are finished, which makes a rerun pick up
where the last one stopped. Dispatch and verify each wave as `workflow:orchestrate` ("Dispatch
in waves", "Act on what comes back") says, with the plan path and the unit's ID as the brief.
The closing **Review** task is handled under "Gate the result", not by an implementer. After
each unit:

1. On success, tick the unit in `plan.md`: with the mod, `mcp__workflow__task_done` with its ID
   (it changes only that line); without it, edit the line. Once every step of a task is ticked,
   verify the task itself: its done-when and the project's checks for its files. Tick it the
   same way when it passes (`task_done` refuses a task with unticked steps). When the steps
   don't fit together, untick the step that owns the file and relaunch it with the failure
   output, so the Tasks tab shows it running and the count stays honest. When no step owns the
   file, add a `- [ ] **T1.n — …**` line under the task, with tier, files and done when, run it,
   and record it under `## Deviations`.
2. Decisions an implementer reports are written under `## Deviations`.
3. If reality forced a different route (a wrong task, an extra file or step), append what
   changed and why to `## Deviations` and tell the user. If it touches the goal, the acceptance
   criteria or an answered question, ask before continuing.

## Gate the result

Run `workflow:review-gate` with kind `code`, the working tree as scope, the plan's issue if any,
and implementers as the ones who fix (plan path, the unit that owns the file, and the finding
verbatim). On pass, tick **Review**. On blocked, stop and report.

Then walk the acceptance criteria one by one: met (and how) or not met (and why).

## Report

- **Plan:** path, tasks ticked, deviations
- **Changed:** `git status --short`
- **Verified:** per task, the commands and outcomes
- **Acceptance criteria:** status of each
- **Review:** pass or blocked; fixed · deferred · rejected; ledger path
- **Open:** deferred findings, unanswered questions, things implementers noticed
- **Next steps** (only on request): `workflow:orchestrate` ("Commit and open the pull request")

## Ready to ship

When the user answers **Ready to ship**: *Commit, push and open the PR*: follow
`workflow:orchestrate` ("Commit and open the pull request"), adding the plan's acceptance
criteria and `Closes` for the plan's issue to the body. *Push and open the PR*: the same
without the commit. *Commit only*: commit and stop. *Not yet*: do nothing.

## Green, review and cleanup

After the pull request is open, start `workflow:watch-pr` on it, without asking, and keep it
running until it is merged. The whole stack is watched, and the change is done when every
pull request is merged.
