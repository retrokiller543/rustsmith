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
- Not on it: do not switch the main checkout. Work in a worktree instead, beside the
  project at `../<project>-worktrees/<branch, / replaced by +>`, never inside it: editors
  index a checkout inside the project as part of it (Java and Rust tooling badly so). With
  neither branch nor worktree existing, run
  `git worktree add -b <branch> ../<project>-worktrees/<folder> <base>`; with a branch but no
  worktree, `git worktree add ../<project>-worktrees/<folder> <branch>`. Then
  `EnterWorktree` that path. With a worktree already listed by `git worktree list`, enter
  it. Apply any worktree setup the project documents.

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

Each unresolved point and who answers it, or "None". One bullet per question, written
`- **<question>** (<who answers>) <background>`: the `/work` **Needs you** tab shows the bold
question as the title and folds the rest behind More…. It lists every bullet that is not "None",
struck through, or marked `Answered: <answer>`. Mark each one that way once it is settled.

## Tasks

- [ ] **T1 — <one reviewable piece>** (rules) — done when: <test command | behaviour>
  - [ ] **T1.1 — <contract: types and signatures>** — tier: junior; files: `…`;
    copy: `<file>` `<symbol>`; adds: `<exact signatures>`; done when: <command>
  - [ ] **T1.2 — <one function or file>** — tier: junior; depends on: T1.1; files: `…`;
    tests: `<input>` → `<expected>`, …; done when: <command>
  - [ ] **T1.3 — …** — tier: junior; depends on: T1.1; files: `…` (beside T1.2)
- [ ] **T2 — <a piece with no steps>** — tier: standard; depends on: T1; files: `…`;
  done when: …
- [ ] **Review** — `workflow:review` passes on the whole change
```

### Writing tasks

The goal is a plan that is fast to build without losing quality: as much as possible built
in parallel, by juniors, because the plan already made every decision. Planning time spent
deciding beats implementation time spent guessing.

Tasks come in two layers. Keep the `- [ ]` lines, bold IDs and indentation exactly as
shown: the `/work` sidebar reads them.
Fields (`tier:`, `depends on:`) may wrap onto indented lines under the bold ID.

- A **task** (`T1`) is one reviewable piece: a commit, or one pull request of a stack. Its
  done-when checks the pieces together. The lead verifies it once all its steps are ticked.
- A **step** (`T1.2`), indented under its task, is one implementer's work. A task small
  enough for one implementer needs no steps.

`depends on:` names tasks or steps. A step also waits for whatever its task depends on.

**Split for juniors.** A step is `tier: junior` when it meets `workflow:orchestrate`'s
junior criteria. Make it meet them by deciding in the plan:

- the exact files the step owns, and the existing file and symbol to copy;
- every new name, signature, type and error variant, written out;
- the test cases as input and expected output, and the test names;
- the command that proves it done.

**Shape for parallel work.**

- **Contract first.** When several steps meet at shared types or signatures, one early
  step lands them (stubs that compile). The steps that fill them in then run side by side.
- **One owner per file.** Within a wave, no two steps touch the same file. Give the shared
  wiring (a module list, a registry, a re-export) to one step, usually the last.
- **Juniors work side by side.** A junior step depends on nothing, or only on a contract
  step, and runs in parallel with its siblings. Prefer many such steps over a chain.
- **Chains stay whole.** Work where each piece needs the one before is one step for one
  implementer, not a chain of juniors: `tier: standard` for a short chain, `tier: senior`
  (with the reason) for a long or tangled one. Juniors handle the small pieces; a feature
  that has to grow in sequence stays with one implementer who keeps it coherent.
- A step is about one file, or one function and its tests: small enough for its done-when
  to prove it alone.

**Keep quality.** Some work stays with a stronger tier: an algorithm whose shape is found
while writing it, a change across many modules, concurrency, migrations, security-sensitive
paths, or a bug whose cause is unknown. Write those as `tier: standard` or `tier: senior`
(with the reason) instead of splitting them into pieces that each guess. Don't split one
cohesive function across steps. Don't split below what a step can verify alone. If a few
minutes of reading cannot make a step junior-ready, mark it standard rather than leave a
gap for a junior to fill.

A task or step names the rules it must respect. Behaviour changes ship with a test. Tier is
standard unless stated; write it on every step.

The final review, open questions and deviations stay with the lead agent, not a task.

Keep `tier:` and `depends on:` on a task's first line; `run_tasks` and the sidebar read
them there.

**With the `/work` mod**, saving `plan.md` (Write or Edit under `docs/plans/`) answers
with what the plan lacks: the `**Branch:**` line, task lines, or a done-when on a task or
step. `run_tasks` and the sidebar read these, so fix them before asking for approval.

## Get approval

Present the path, the goal, the tasks and the open questions, and iterate until the
user approves. Nothing is implemented before that. A plan already approved in plan mode
just needs saving here unchanged. Then hand off to `workflow:implement`.
