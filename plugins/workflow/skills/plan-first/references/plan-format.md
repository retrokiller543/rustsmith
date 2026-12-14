# Plan format

Read while writing or changing a plan (`workflow:plan-first`, "Write the plan"). The plan is a
file an implementer subagent can work from without coming back to ask. It is written as a draft
at the path `work` hands out and committed as the file below once approved; after that only ticks
and prose under `## Deviations` may change.

## The file

Path: `docs/plans/YYYY-MM-DD-slug/plan.md`, with today's date and a 2–4 word kebab-case
slug, unless the project already keeps plans elsewhere. The `/work` sidebar locates a
plan through its `**Branch:**` line and tracks progress through the `- [ ]` / `- [x]`
task lines, so keep those two exactly as shown. A path, glob, command or
identifier goes in backticks, since `*.log` in plain text is read as Markdown.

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

## Stacks

- **Stack 1**: base `master`
  1. `feat/42-first-part`: T1, T2
  2. `feat/42-second-part`: T3
- **No branch**: T4

## Files to touch

One path per line; for a repeated pattern, name it once with a few example paths.

## Open questions

Each unresolved point and who answers it, or "None". One bullet per question, written
`- **<question>** (<who answers>) <background>`: the `/work` **Needs you** tab shows the bold
question as the title and, once its card is open, the rest below it as Markdown. It lists every
bullet that is not "None", struck through, or marked `Answered: <answer>`. Mark each one that way
once it is settled.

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

## Stacks

`## Stacks` is one line per stack, ``**Name**: base `branch` ``, or `**Name**` alone for origin's
default branch. Under it the branches, bottom first, each `` `name`: `` and the whole tasks
(`T1`, never a step) it holds, in order. Every task sits on exactly one branch, or under **No branch**. The bottom branch of
the first stack equals the `**Branch:**` line. A base may be a branch of an earlier stack, not of
its own or a later one. Branch names follow `forge:git`; a pull request is one branch. A plan with
one branch may leave the section out: its `**Branch:**` line then holds every task. The mod reads
this section when the draft is shown, and refuses a line that fits none of these forms.

## Writing tasks

The goal is a plan that is fast to build without losing quality: as much as possible built
in parallel, by juniors, because the plan already made every decision. Planning time spent
deciding beats implementation time spent guessing.

Tasks come in two layers. Keep the `- [ ]` lines, bold IDs and indentation exactly as
shown: the `/work` sidebar reads them.
Fields (`tier:`, `depends on:`) may wrap onto indented lines under the bold ID.
The bold title itself may wrap too, onto lines indented past the task line, as long as it closes with `**`.

- A **task** (`T1`) is one reviewable piece: a commit, or one pull request of a stack. Its
  done-when checks the pieces together. The lead verifies it once all its steps are ticked.
- A **step** (`T1.2`), indented under its task, is one implementer's work. A task small
  enough for one implementer needs no steps.

`depends on:` names tasks or steps. A step also waits for whatever its task depends on.

A tick means work-complete: the lead verified the done-when. A task is complete once the review
of its branch passed. A step or task may start once what it depends on on its own branch is
ticked. What it depends on on another branch must be complete first.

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

**With the `/work` mod**, saving `plan.md` with Write or Edit, as a draft under
`.tasks/drafts/` or under `docs/plans/`, answers with what the plan lacks: the `**Branch:**`
line, task lines, or a done-when on a task or step. `run_tasks` and the sidebar read these, so
fix them in the draft, before `ready`: an approved plan can no longer be changed.
