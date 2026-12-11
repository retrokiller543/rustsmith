# Let the workflow mod do the bookkeeping from plan to pull request

**Branch:** feat/20/17-questions-in-project
**Issue:** #17 (epic #20)

## Goal

Agents spend tokens on clerical work the `/work` mod already has the data for: copying
rules into reviewer prompts, writing the gate ledger by hand, working out task waves and
assembling pull request bodies. Questions asked with `ask_user` are lost on restart. Move
that work into the mod, keep the judgement (planning, tiers, fixes, deferrals, the "why"
of a PR) with the model, and keep implementers running checks and reading full output.

The work lands as a GitHub stack of five pull requests, one per sub-issue, in the order
of the task groups below, on top of #19 (which fixes the tab #17 reported). This plan
lives on the first branch of the five; each later branch builds on it and is named
`feat/20/<issue>-<slug>`.

## Acceptance criteria

- A question asked with a worktree is written to the project and is back in **Needs you**
  after a restart or in another session; answering it marks it `Answered:` in the file,
  never deletes it. Writing it does not make `review.json` or `gate.json` stale. (#17)
- A repository can be switched to memory-only questions with `/work questions off`.
- Reviewers start with their constitution preloaded and the project's `P#` rules
  appended; `workflow:review` no longer tells the lead to paste rule text.
- An implementer's commit, push, stash, reset or pull request command is never allowed
  silently: a forge grant lets it through, anything else asks the person.
- The mod writes `gate.json` and `review-findings.md`; the lead only opens the gate, sets
  dispositions and asks for the verify pass, through one tool.
- A manual finding with no exact past decision but a similar one (same rule, similar
  wording, any branch of the repository) shows in **Needs you** with the earlier answer
  offered as a one-press choice. It is never settled without the person.
- `open_pr` builds the PR body from the gate, the review's tools and the code-line count,
  shows the exact title and body for approval (or uses an `open-pr` grant), then pushes
  and opens it on GitHub or Forgejo.
- When the gate passes on a current tree, **Needs you** offers "ready to ship".
- `run_tasks` spawns the implementers of a plan's ready tasks and returns at once;
  `task_done` ticks a task. Spawning implementers with the Agent tool keeps working.
- Writing a `plan.md` without a `**Branch:**` line, task lines or done-whens gets an
  immediate note back to the model.

## Approach

**Questions in the project (#17).** `ask_user` with a worktree appends one bullet to a
questions file in that worktree, uncommitted; the mod never commits.

| The worktree has | File |
|---|---|
| a plan (`findPlan` finds one for its branch) | `docs/plans/<plan>/questions.md` |
| no plan | `docs/plans/questions/<branch, / replaced by +>.md` |
| no worktree given, or questions are off | memory only, the item marked "not saved" |

Format, read by the multi-line bullet reader `plan.ts` already has:

```markdown
- **Q4** (asked 2026-12-10): Does select-all cover only the current page?
  Options: current page · all matching rows
  Context: affects the Table selection model in T3.
  Answered: current page only (2026-12-10)
```

The `questions` atom becomes a cache rebuilt from these files on each local refresh;
`next` is one past the highest `Q<n>` in any file or the atom. Writes per file go through
one queue (the `serially` pattern in `findings/report.ts`). Answers from **Send** add the
`Answered:` line; `close_question` adds `Closed: <reason>`; both settle the bullet.
`fingerprint()` in `records.ts` excludes `docs/plans/*/questions.md` and
`docs/plans/questions/` with git pathspec excludes, and `review/references/records.md`
shows the same command. `/work questions on|off` is kept per repository (keyed by the main
checkout's path) in `$.store`; default on.

**Rules preloaded.** Agent files take `skills:`: `rules:reviewer` and
`rules:security-reviewer` preload `rules:constitution`, `rust-core:reviewer` preloads
`rust-core:constitution`. The existing `agent.spawn` hook appends the `P#` rules (and
un-numbered conventions) from `AGENTS.md`/`CLAUDE.md` at the worktree root and in the
directories the change touches, next to the decisions note it already appends. The review
skill passes the worktree and the change set only. The first task checks in a live session
that a plugin agent's `skills:` preloads the other plugin's skill whole.

**Implementer limits.** A `tool.check` hook on Bash in the workflow mod: for an agent the
run board knows as an implementer, a git commit, push, stash, reset or checkout of files,
or a `gh pr` / `tea pulls` / `fj pr` command, has an `allow` verdict turned into `ask`
unless its reason is a forge grant (`forge grant …`). It works in either chain order:
above forge it sees forge's grant verdict, beneath it forge still turns its `ask` into an
`allow` when a grant matches. Forge gains a `commit` grant action (target: branch).

**Gate ledger in the mod.** A `gate` tool with an `action`: `open` (rows from the current
`review.json`: every fail, manual and not-checked result, IDs `F1…`, state `ledger`),
`decide` (`row`, `disposition`, `reason`; `deferred` and `rejected` need a reason),
`fixing`, `verify` (after the re-review: a row whose rule and file no longer fail is
`resolved`, one still failing `not-addressed`; new failures become new rows), and
`close` (`pass` when every row is settled and verified, else `blocked`). The mod stamps
`head` and `fingerprint`, writes `gate.json` and regenerates `review-findings.md` on every
action. The skill shrinks to when to call each action and how findings are judged.

**Similar decisions.** Every decision is also kept in `$.store`, keyed by repository, so
it outlives the worktree. For a manual finding with no exact decision, the mod scores past
decisions of the same rule ID by word overlap (Jaccard on lowercased words of three
letters or more, threshold 0.5) and puts the best one on the **Needs you** item as a
shorthand: "Same as before: <answer>". The reviewer's prompt no longer lists every past
decision, only exact matches.

**open_pr.** Input: `title`, `why`, `changes` (lines), optional `notes`, `issues`
(closing and referenced), `base`, `draft`. `tool.check` refuses a protected branch, a
dirty tree, an existing PR for the branch, or a gate that is not `pass` and current; else
it answers `ask` with the full title and body, or `allow` under an `open-pr` grant. The
body adds Verification from `review.json`'s tools and the gate counts, deferred rows under
Notes, and the code-line count (`git diff --numstat <base>...HEAD`, excluding Markdown,
`docs/`, test directories and files, snapshots and lockfiles). `tool.run` pushes with
`git push -u origin <branch>` and runs `gh pr create` or `tea pulls create`. A base that
is another open PR's branch on GitHub returns the link and tells the lead to register the
stack with the stacks skill. The **Ready to ship** item shows for a worktree whose gate is
`pass` and current and whose branch has no PR; its shorthands are "Commit, push and open
the PR", "Commit only" and "Not yet".

**Task waves.** `run_tasks` takes the plan path (or a worktree) and optional task IDs. It
reads tasks with `parsePlan`, picks the unticked tasks whose `depends on` are ticked,
holds back any whose `files:` overlap an earlier pick, and spawns each with
`$.agent.spawn` in the background: `subagentType` from its tier, the prompt the
orchestrate brief for a plan task (plan path, task ID, absolute worktree). It returns the
agent IDs at once; reports reach the lead as background agents' do, and the lead verifies
as today. `task_done` ticks one task line. The plan check is a `tool.call` hook on Write
and Edit of `docs/plans/*/plan.md` that adds `context` naming what is missing.

## Rules check

- GENERAL rules on tests — every behaviour change ships with a `claude plugin test` test;
  the live-session checks are recorded in the task, not instead of tests.
- GENERAL rules on errors — a failed file write in `ask_user` keeps the question in
  memory and says "not saved" in the tool result instead of failing the call.
- GENERAL rules on compatibility — `gate.json`, `review.json` and `decisions.json` keep
  `version: 1`; a gate written by an older skill still reads. Questions already in the
  atom are written to the project on the first refresh after upgrade.
- Forge's rule that nothing is written to a forge without approval — `open_pr` asks with
  the exact text or runs under a recorded grant; the mod never commits.
- `[manual]` rules — never settled by a similar-decision match; the match is a
  suggestion the person presses.

## Files to touch

- `plugins/workflow/hooks/work/inbox/questions.ts`, `inbox/collect.ts`, `inbox/answers.ts`,
  `inbox/register.tsx`, new `inbox/store.ts` (questions files)
- `plugins/workflow/hooks/work/records.ts`, `local.ts`, `register.tsx`
- `plugins/workflow/hooks/work/findings/report.ts`, `findings/model.ts`, `decisions.ts`,
  new `findings/similar.ts`
- new `plugins/workflow/hooks/work/gate/` (tool, ledger model, markdown)
- new `plugins/workflow/hooks/work/ship/` (`open_pr`, body, ready-to-ship item)
- new `plugins/workflow/hooks/work/tasks/` (`run_tasks`, `task_done`, plan check),
  `plan.ts`
- `plugins/workflow/types/index.d.ts`
- `plugins/forge/hooks/grants/` (`spec.ts`, `intent.ts`, `model.ts`: the `commit` action)
- agent files: `plugins/rules/agents/*.md`, `plugins/rust-core/agents/reviewer.md`
- skills: `workflow:review`, `review-gate`, `implement`, `orchestrate`, `plan`,
  `review/references/records.md`; `README.md`
- tests next to each, under `hooks/work/tests/` and `plugins/forge/hooks/grants/tests/`

## Open questions

- **File the issues?** (user) An epic, "Workflow: let the mod do the bookkeeping from
  plan to pull request", with #17 and four new sub-issues, one per PR below (drafts in the
  session). Their numbers replace `#17` in the Issue line and name the later branches.
  Answered: filed as epic #20 with #17, #21, #22, #23 and #24 (2026-12-10)
- **Stack on #19?** (user) PR 1 changes the same inbox files as #19, so it is based on
  `fix/17-needs-you-questions` and the stack starts with #19.
  Answered: yes, stacked on #19 (2026-12-10)

## Tasks

PR 1, #17: questions in the project

- [x] **T1 — Questions files and the atom as their cache** (GENERAL tests, errors) —
  files: `inbox/questions.ts`, new `inbox/store.ts`, `inbox/answers.ts`,
  `inbox/collect.ts`, `inbox/register.tsx`, `local.ts`, `records.ts`,
  `review/references/records.md`, `types/index.d.ts`, `README.md`; reuse: `findPlan` and
  `openQuestions` in `plan.ts`, `serially` from `findings/report.ts`, `writeRecord`'s
  write-then-rename; done when: tests show a question written to the plan's
  `questions.md` and to the branch fallback, read back after the atom is cleared,
  `Answered:` and `Closed:` written on send and close, ids continuing past the files'
  highest, a write failure answering "not saved", and the fingerprint unchanged by a
  questions file
- [x] **T2 — `/work questions on|off` per repository** — depends on: T1; files:
  `register.tsx`, `inbox/store.ts`; done when: a test shows `off` keeps a new question in
  memory only and `on` writes it

PR 2, #21: rules preloaded, implementer limits enforced

- [ ] **T3 — Preload constitutions, append P# rules at spawn** (tier: senior — check in a
  live session that `skills:` in a plugin agent preloads another plugin's skill whole,
  and fall back to appending the constitution at spawn if it does not) — files:
  `plugins/rules/agents/reviewer.md`, `security-reviewer.md`,
  `plugins/rust-core/agents/reviewer.md`, `register.tsx`, `findings/report.ts`,
  `skills/review/SKILL.md`; done when: a test shows the appended `P#` block for root and
  nested `AGENTS.md`, and a live review run shows reviewers citing rule text the lead
  never sent
- [ ] **T4 — Implementer limits and the commit grant** — files: `register.tsx`, new
  `limits.ts`, `plugins/forge/hooks/grants/{spec,intent,model}.ts`, forge grant skill,
  `skills/orchestrate/SKILL.md`, `skills/implement/SKILL.md`; reuse: forge's
  `readCommand`/`readIntent` shapes for parsing; done when: tests show an implementer's
  `git commit` turned from allow to ask, left alone under a forge grant, the lead's own
  commit untouched, and `/grants add commit branch` accepted

PR 3, #22: the gate ledger in the mod, similar decisions

- [ ] **T5 — `gate` tool writes the ledger** — files: new `gate/` (tool, model,
  markdown), `records.ts`, `inbox/collect.ts`, `skills/review-gate/SKILL.md`,
  `review/references/records.md`; reuse: `readReviewFile`, `fingerprint`,
  `writeRecord`; done when: tests walk open → decide → fixing → verify → close to `pass`
  and to `blocked`, a `deferred` row without a reason is refused, and the written
  `gate.json` reads back through `records.ts`
- [ ] **T6 — Decisions across branches and similar-decision suggestions** — depends on:
  T5; files: `decisions.ts`, new `findings/similar.ts`, `findings/report.ts`,
  `inbox/collect.ts`, `register.tsx`; done when: tests show a decision kept in `$.store`,
  a similar one on another branch offered as "Same as before: …", a different rule ID
  never matched, and the reviewer note listing exact matches only

PR 4, #23: one-step pull request

- [ ] **T7 — `open_pr` and Ready to ship** — depends on: T5; files: new `ship/`,
  `register.tsx`, `inbox/collect.ts`, `skills/implement/SKILL.md`, `README.md`; reuse:
  forge detection in `forge.ts`, `isProtectedBranch` logic, the gate record; done when:
  tests show refusals (protected branch, dirty tree, gate not current, existing PR), the
  ask carrying the exact body with code-line count and deferred rows, push then
  `gh pr create` / `tea pulls create` on allow, and the Ready to ship item appearing only
  for a current passing gate without a PR

PR 5, #24: task waves and the plan check

- [ ] **T8 — `run_tasks`, `task_done` and the plan check** (tier: senior — confirm in a
  live session how a plugin-spawned background agent's report reaches the lead, and
  return the agent IDs so the lead can wait on them either way) — files: new `tasks/`,
  `plan.ts`, `register.tsx`, `skills/implement/SKILL.md`, `skills/plan/SKILL.md`; reuse:
  `parsePlan`, `tierOf`, `runStarted`; done when: tests show the ready wave picked with
  overlapping files held back, one spawn per task with the right agent and brief,
  `task_done` ticking only its line, and the plan check's context for a plan missing its
  Branch line and done-whens
- [ ] **Review** — `workflow:review` passes on each PR of the stack

## Deviations

- T1: `close_question` takes an optional `reason`, written as `Closed: <reason>`
  (default "no longer matters").
- T1: a question whose file write fails, or that is asked before the first refresh found
  its worktree, stays in memory marked "not saved", and each refresh retries the write.
  That retry also moves questions held in the atom before the upgrade into files.
- T1: question numbers come from the session's counter and the files of every known
  worktree. Two sessions asking within one refresh (15 s) can still mint the same `Q<n>`
  in different worktrees; the tab's element keys survive that (#19), drafts may mix.
  Left as is.
- T2: the switch is the `$.store` key `workflow:questions-in-files:<repo>`; only an
  explicit `false` turns it off. The command finds the repository from the session's
  working directory.
- T1: questions files are written in place with `$.fs.write(..., { ifVersion })`, not
  write-then-rename. A rename cannot carry a version, and several sessions append to the
  same file, so not losing another session's change mattered more than a reader never
  seeing a half-written file. The number of a new question is chosen from the text being
  edited, so it is retried with the file's new content after a version miss (up to 5
  tries). A write that rejects is stat-ed and written once more at the current version,
  as the engine docs advise, before the question counts as not saved. This replaces
  "Left as is" above for numbers; items and closes are now keyed by worktree and id.
- Questions storage, decided by the user after T1/T2 shipped in #28 (2026-12-10): answered
  questions must not pile up in the repository; anything worth keeping already lands in the
  plan (`Answered:` under Open questions, Deviations). A worktree's questions now live in
  `.tasks/<branch, / as +>/questions.md`, untracked through `info/exclude` (added before
  the first write; a failure leaves the question "not saved"). The plan-file and
  `docs/plans/questions/` paths and the `/work questions on|off` switch (T2) are gone; the
  fingerprint excludes `.tasks/` instead. A detached HEAD keeps questions in memory. Once
  per checkout and session the mod removes the `questions.md` of every `.tasks/` folder
  whose branch no longer exists; a removed worktree takes its `.tasks/` along. The table
  and fingerprint paragraph under Approach describe the T1/T2 design as first built.
