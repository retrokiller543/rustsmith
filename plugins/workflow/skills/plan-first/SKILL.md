---
name: plan-first
description: 'Use when the person wants a change to code that needs thinking through before it is built ("work on #42", "I have an idea for X", "build the CSV export", "carry on with the plan", "plan this"), from an issue (#42, owner/repo#42, an issue URL) or a description, or wants to resume a plan. The default flow from idea to merge: reads the issue, the code and the rules, writes a plan and gets it approved in Needs you, builds it in dependency waves through workflow:orchestrate, passes workflow:review-gate, opens the pull requests, watches them until green, hands them to the person to review and merge, then cleans up. A change that fits one pull request with nothing to design, or "just do it", is workflow:act-first.'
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
tracker, except the issue of deferred findings that `workflow:review-gate` describes; edit the
approved plan beyond ticks and prose under `## Deviations` (the mod refuses more, also a task,
branch, stack or open question written there); move into a worktree. The limits on commit, push and
pull requests are in `workflow:orchestrate`.

## Understand the request

With an issue, read it completely through `issues:issue` (or `forge:forge` when the `issues`
plugin is not installed): body, comments, linked, parent and sub-issues. Its acceptance
criteria become the plan's. With a description, take it as stated; having no issue is fine.

Read first: the issue, the code it touches and the rules (next two sections). Then ask only what
reading cannot settle: a gap in the request, or two sources that disagree. Detect the answer
where you can and put it first, with its evidence (`path:line`, the issue's words), so the
person confirms or corrects. Ask as `workflow:orchestrate` ("Ask the user") says, before going
deeper.

## Gather the rules

Read the rule sources listed in `workflow:orchestrate` ("Where rules come from"), including
nested instruction files under the directories the change will touch. Keep a list of the rules
this change could run into.

## Study the code

Read what will change and the nearest existing examples of the same kind of thing. Refer to
actual files, functions and patterns, and plan to reuse them rather than inventing new ones.
Every assumption the plan depends on gets checked against the code. If part of the change lives
in a repository you cannot read, say so and park it under open questions or in its own plan.

## Write the plan

Read `references/plan-format.md` whenever you write or change a plan: the layout, what the
`/work` sidebar reads, the `## Stacks` section and the rules for cutting tasks. You stay in the
base checkout throughout, and the plan is not committed until it is approved.

- **With the `/work` mod:** call `mcp__workflow__work` with `action: draft`, a `slug`
  (`YYYY-MM-DD-slug`) and the issues. It answers with the path, `.tasks/drafts/<slug>/plan.md`
  in the base checkout, which git never sees. Write the plan there.
- **Without it:** write the same file at that path yourself, after `git check-ignore -q .tasks/x`
  (when it fails, add `.tasks/` to `$(git rev-parse --git-common-dir)/info/exclude`).

## Get approval

Nothing is built before the person approves. Iterate on the draft until it is finished, with
every open question answered.

- **With the mod:** call `work` with `action: ready`. The draft shows in Needs you as
  "Approve this plan: <title>" and the person is notified. They press Read there for the text and
  answer Approve or Changes needed. Only that answer counts, for the exact text they saw:
  after an edit, call `ready` again. Once they approved, call `work` with `action: approve`: the
  mod makes the bottom branch's worktree and commits the plan there as
  `docs/plans/<slug>/plan.md`. For each later branch of `## Stacks`, call `work` with
  `action: branch` when its turn comes.
- **Without it:** ask for approval as `workflow:orchestrate` ("Ask the user") says. On a yes,
  make each branch's worktree as "Branch and worktree" there says, copy the draft to
  `docs/plans/<slug>/plan.md` in the bottom one, and commit just that file with `git -C`.

A plan already approved in plan mode is saved the same way, unchanged.

## Locate the plan and check the ground

Use the given path. Without one, look for `docs/plans/*/plan.md` in the base checkout and in the
worktrees `git worktree list` shows, and take the plan whose branches the user means; if there is
no match or more than one, ask as `workflow:orchestrate` ("Ask the user") says. Once approved, the
plan is committed on the bottom branch of the first stack, so each branch built on that one carries its own copy: read, tick and note deviations
in the copy of the branch you are building on. A plan the session registered (the one `plan` or
`worktree` names, or the session's own when neither is given) runs as registered: `run_tasks`
starts each ready unit in the worktree of its own branch, in every stack, and `task_done` ticks
the copy of the unit's branch. A plan that another session registered is refused, and the answer
says whose it is. Only a plan no session registered takes the plain route: `run_tasks` starts every
ready unit in the worktree that holds the copy it is given, so with more than one branch always
pass `tasks`, naming only the units of that branch; the branches of a later stack that starts from
another base have no copy there, so tick in the one on the first stack's top branch, and brief
their implementers yourself with the worktree of their own branch.

Only approved plans run. Every entry under open questions must be "None" or answered; raise
any that is not before starting. Then check:

- Each branch you are about to build on has its worktree (`work` with `action: branch`, or by
  hand as in "Get approval"). Stay in the base checkout: implementers get the worktree's path.
- `git -C <worktree> status --short` is clean apart from what the plan accounts for. Ask about
  anything else as `workflow:orchestrate` ("Ask the user") says, since it would end up mixed into
  the result.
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
   file, the plan is frozen, so describe the fix-up under `## Deviations` and brief an implementer
   with that text; the Tasks tab does not show it.
2. Decisions an implementer reports are written under `## Deviations`.
3. If reality forced a different route (a wrong task, an extra file or step), append what
   changed and why to `## Deviations` and tell the user. If it touches the goal, the acceptance
   criteria or an answered question, ask as `workflow:orchestrate` ("Ask the user") says before
   continuing.

## Gate the result

Run `workflow:review-gate` for each branch with kind `code`, the whole branch against its base as
scope, the plan's issue if any, and implementers as the ones who fix (`workflow:orchestrate`,
"Who makes a fix"; the brief names the plan path and the unit that owns the file). Name the branch,
its base and its worktree in the scope: implementers may have committed part of the work. On pass,
tick **Review**. On blocked, stop and report.

Before the gate of a stack's top branch, have the tidying that the gates below it deferred fixed on
that branch. After the last gate, draft the issue of deferred findings. Both are in
`workflow:review-gate` ("How findings are judged").

Then walk the acceptance criteria one by one: met (and how) or not met (and why).

## Report

- **Plan:** path, tasks ticked, deviations
- **Changed:** per branch, `git -C <worktree> diff --stat --merge-base <base>`, and `status --short` for new files
- **Verified:** per task, the commands and outcomes
- **Acceptance criteria:** status of each
- **Review:** pass or blocked; fixed · deferred · rejected; ledger path
- **Open:** deferred findings, unanswered questions, things implementers noticed
- **Next:** the pull request, as "Ship" says

## Ship

When the gate passes, follow `workflow:orchestrate` ("Commit and open the pull request"),
adding the plan's acceptance criteria and `Closes` for the plan's issue to the body. `open_pr`
asks the person itself: put nothing about it in Needs you.

## Green, review and cleanup

After each pull request is open, start `workflow:watch-pr` on it, without asking, and keep it
running until it is merged. The whole stack is watched, and the change is done when every
pull request is merged.

**Green.** Handle every event as `workflow:watch-pr` says until each pull request is open, its CI
is green (or there is none) and no bot thread is open. Do not hand over earlier.

**Hand off.**

- **With the mod:** call `work` with `action: handoff` and the plan's `slug`. It reads every pull request from the forge
  and refuses, naming each branch that is not green or whose worktree is not at the pull request's
  head. Fix what it names and call it again. It answers with a summary per branch (pull request,
  what it holds, findings the gate deferred) and puts it in Needs you; give the person that summary
  and say where it is. Keep watching.
- **Without it:** say the same in your reply: each pull request with its link, what it holds, the
  deferred findings.

**Review.** The person comments on the pull requests. Fix and answer as `workflow:watch-pr` says:
fixes and replies wait for their yes unless a grant covers them, and what a stranger asks for always
waits. A pull request that turns red again after the handoff is back at green: fix it before asking
again. You never merge: the person does.

**Cleanup.** Once every pull request is merged:

- **With the mod:** call `work` with `action: cleanup` and the plan's `slug`. It removes each
  branch's worktree, local branch and records, then the draft, the approved text and the entry. A
  branch stays, and is listed with the reason, when its worktree is dirty (untracked files count;
  ignored files go with the worktree), locked, has another branch checked out or another worktree
  inside it, when this session or an agent or reviewer is working in it, when the branch is
  protected, or when it holds a local commit that is in none of the plan's merged pull requests. The
  entry stays too; solve each reason without forcing anything, and call `cleanup` again. In a GitHub
  stack, GitHub rebases the pull requests above a merged one: such a branch goes too, as long as
  all its commits are in the merged pull requests, and the answer names the local commit it had.
- **Without it:** the manual steps in `workflow:watch-pr` ("When it ends"), for each merged branch.

**Give up or take over.** `action: give-up` ends the entry of a plan that will not be finished, or
whose approved text is lost. It deletes nothing: the worktrees, branches and pull requests stay for
the person. `action: take-over` makes the plan of a session that is gone this session's; it is
refused while that session may still run. Each puts a question in Needs you first: tell the person,
and call it again once they approved it there. Pass the plan's `slug` with both.
