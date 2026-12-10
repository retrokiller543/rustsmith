---
name: plan
description: Write an implementation plan before any code - starting from a GitHub or Forgejo issue (#42, owner/repo#42, an issue URL) or a free-form description - by reading the issue, the affected code and all applicable rules (numbered constitutions, P# rules in AGENTS.md, CLAUDE.md), then recording goal, acceptance criteria, approach, rules check and implementer-ready tasks with their tier (workflow:orchestrate) in docs/plans/YYYY-MM-DD-slug/plan.md on the plan's own branch, using a git worktree when that branch is not checked out. Use when asked to plan, spec or design a change, or to save a plan approved in plan mode. Build it afterwards with workflow:implement.
argument-hint: <issue | description>
---

# Plan

`$ARGUMENTS` is an issue reference or a description. The output is a plan file that an
implementer subagent can work from without coming back to ask. No code gets written
here.

The flow is three layers: **what** (goal and acceptance criteria), **how** (approach,
checked against the rules) and **pieces** (tasks sized for one implementer each).

## Understand the request

With an issue, read it completely through `issues:issue` (or `forge:forge` when the
`issues` plugin is not installed): body, comments, linked, parent and sub-issues. Its
acceptance criteria become the plan's.

With a description, take it as stated and ask once whether an issue exists; having none
is fine.

Collect everything unclear - goal, scope, behaviour that has to be chosen - and ask it
all in one message before going deeper. Gaps in the spec are filled by the user, not by
assumption.

## Gather the rules

Read the rule sources listed in `workflow:orchestrate` ("Where rules come from"),
including nested instruction files under the directories the change will touch. Keep a
list of the rules this change could run into.

## Study the code

Read what will change and the nearest existing examples of the same kind of thing.
Refer to actual files, functions and patterns, and plan to reuse them rather than
inventing new ones. Every assumption the plan depends on gets checked against the code.
If part of the change lives in a repository you cannot read, say so and park it under
open questions or in its own plan.

## Pick the branch and checkout

Each plan is tied to one branch, named and based as `forge:git` describes (the project's
own instructions or branch pattern win).

- Already on it: stay.
- Not on it: do not switch the main checkout. Work in a worktree instead. With neither
  branch nor worktree existing, `EnterWorktree` with the branch name. With a branch but
  no worktree, run `git worktree add .claude/worktrees/<branch, / replaced by +> <branch>`
  and `EnterWorktree` that path. With a worktree already listed by `git worktree list`,
  enter it. Apply any worktree setup the project documents.

Be inside the worktree before writing the plan, so the file is committed on the branch
it describes. New branches start from the project's integration branch: whatever its
instructions say, else `origin`'s default (`git symbolic-ref refs/remotes/origin/HEAD`).

## Write the file

Path: `docs/plans/YYYY-MM-DD-slug/plan.md`, with today's date and a 2–4 word kebab-case
slug, unless the project already keeps plans elsewhere. The `/work` sidebar locates a
plan through its `**Branch:**` line and tracks progress through the `- [ ]` / `- [x]`
task lines, so keep those two exactly as shown.

```markdown
# <Title>

**Branch:** fix/42-tz-offset
**Issue:** #42          (omit if none; owner/repo#42 for another repository)

## Goal

A few sentences: what changes, and why.

## Acceptance criteria

- Observable outcomes, from the issue or agreed with the user; every one is covered by
  some task.

## Approach

Only the chosen route. Mention compatibility, ordering and rollout where they matter.

## Rules check

One line per affected rule, by ID, saying how the plan satisfies it, e.g.
`GENERAL-3 — parse_offset returns OffsetError`. A `[manual]` rule the change touches
becomes an open question for the user unless they already decided it. Settle any
conflict here, or write "no rules affected".

## Files to touch

One path per line; for a repeated pattern, name it once with a few example paths.

## Open questions

Each unresolved point and who answers it, or "None". One bullet per question: the `/work`
**Needs you** tab lists every bullet that is not "None", struck through, or marked
`Answered: <answer>`. Mark each one that way once it is settled.

## Tasks

- [ ] **T1 — <single focused change>** (rules) — files: `…`; reuse: `…`;
  done when: <passing test | command output | behaviour>
- [ ] **T2 — …** (…) — tier: junior; depends on: T1; …
- [ ] **Review** — `workflow:review` passes on the whole change
```

### Writing tasks

An implementer receives only the plan and its task ID, so each task has to stand on its
own for the tier that will build it.

- Default to **a single task**. Split only at real seams: work that must land in
  sequence, work on disjoint files that can run in parallel, or a part that deserves its
  own commit and review. Smaller is not a reason.
- A task names its files, what to reuse, and the rules it must respect; anything its
  tier is not allowed to decide is already decided in the plan.
- A task has a concrete done-when. Behaviour changes ship with a test.
- `depends on:` marks ordering. Independent tasks with disjoint files can run together.
- Tier is standard unless stated. Write `tier: junior` only when nothing is left open,
  and `tier: senior` (with the reason) only when the task stays hard or open after
  planning. Deciding more in the plan beats raising the tier; see
  `workflow:orchestrate` for the criteria.

The final review, open questions and deviations stay with the lead agent, not a task.

## Get approval

Present the path, the goal, the tasks and the open questions, and iterate until the
user approves. Nothing is implemented before that. A plan already approved in plan mode
just needs saving here unchanged. Then hand off to `workflow:implement`.
