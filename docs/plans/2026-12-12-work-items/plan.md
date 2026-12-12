# Work items: one plan, its stacks, and the stages every /work panel reads

**Branch:** fix/workflow/42-lead-gets-reports
**Issue:** #42

> Approved 2026-12-12. Paths are relative to
> `plugins/workflow/hooks/work/` unless they start with `skills/`, `types/` or `plugins/`.

## Goal

The `/work` mod stops guessing what a piece of work is. A session registers **one active
plan**, which names its issues and declares one or more **stacks** of PR branches. The mod
creates each branch's worktree, commits the approved plan, tracks every task and PR through
six **stages**, and gives the person one place to answer: a sectioned **Needs you** inbox.
The lead stays in the checkout the session started in and never enters a task worktree.

The loop at the centre is: **the lead asks in Needs you, the person is notified, the person
answers.** The lead broke it while writing this very plan, by asking in its replies, so the
plan fixes why that happened as well as the gate bugs found on #44 and #46.

Work runs in one of two modes on top of the same orchestration: **plan-first**, the normal flow
and the one the mod supports best, and **act-first**, for small or "just do it" work that needs no plan but
keeps the guardrails.

## Acceptance criteria

**Asking the person**
- The lead puts two kinds of question in Needs you, through `ask_user`, and the person is
  notified: the open questions of a plan, and later any question that does not block the work or
  that follows from what was agreed. Replies report and explain.
- The dialog (AskUserQuestion) is for a question the work cannot go on without, and for a small
  choice that follows from what the person just said, such as filing an issue for a gap they
  pointed out, or ways to build something shown side by side.
- The lead never asks what a mod already asks or checks: manual review findings and plan approval
  are put in Needs you by the workflow mod, `open_pr` asks for the pull request, and the forge mod
  asks for a commit or push without a grant.
- One section in `workflow:orchestrate` says how to ask. Every other skill of the plugin points
  to it, and none tells the lead to ask in a message or to "stop and ask" without saying where.
- The rule is also a short section of the system prompt, so it holds before any skill is loaded
  and after a compaction.
- A question asked without a worktree is saved in the base checkout, so it survives a restart and
  keeps its number. When `ask_user` fails, the agent is sent to the dialog, not to the chat.

**Skills in two layers**
- `workflow:orchestrate` is the bottom layer: how to drive subagents, and nothing about where the
  work came from. It takes over from `workflow:implement` the waves, judging reports and verifying.
- `workflow:plan-first` is the full flow from idea to cleanup. It replaces `workflow:plan` and
  `workflow:implement`.
- `workflow:act-first` does not plan the work ahead. The lead plans as it goes and picks the right
  implementer for each piece as it comes up. It may still write itself a plan, but that plan is
  never committed, registered or tracked. It keeps these guardrails: a working branch in its own
  worktree, the limits on implementers, questions in Needs you, the same review gate as plan-first before a
  pull request, and approval for a push unless a grant covers it.
- Plan-first is the default. Act-first is for a change that fits one pull request with no open design
  question, or whenever the person says to just do it. When act-first work outgrows that, the lead
  proposes a plan in Needs you, and the branch it has becomes the plan's bottom branch.
- `/work` shows an act-first item with its branch, PR and stage, beside the plan. It has no
  tasks and no plan approval, and does not count towards the one-plan limit.

**Found from plain text**
- The person never types a skill's name. Each skill of these plugins is loaded from what they write,
  such as "work on #42", "I have an idea for X", "just fix the typo check", "what did the reviewer say"
  or "carry on with the plan". A description opens with when to use the skill, in the words a person
  uses, because the list the agent sees cuts long ones off at the end.
- No skill tells the person to run another one. It loads the next one itself, or says in plain
  words what it can do next.

**Plan and registry**
- The lead writes the draft at `<base>/.tasks/drafts/<slug>/plan.md`, a path the mod hands out
  when the plan is registered. `master` stays clean while the person iterates.
- A session works on one plan. Registering a second is refused until the first is at stage
  Review or later. Another session in the same repo may hold its own plan; the UI shows it
  read-only, and the docs advise strongly against working on two at once.
- A finished draft shows in Needs you as "Plan ready", and only the person's answer there lets the
  plan be approved, for exactly the text they saw.
- After approval the plan is frozen: the mod refuses an edit to anything but tick marks and
  the `## Deviations` section.
- On approval the mod creates the bottom branch's worktree and commits
  `docs/plans/<slug>/plan.md` there. It changes docs only, so nothing is built.
- When the last unit of a branch in the first stack is ticked, the mod commits the plan as it
  then reads onto that branch, before its review, so the gate covers it.
- Worktrees are created by the mod, only for branches `## Stacks` declares, and registered as
  they are made.
- The Tasks tab, `run_tasks` and `task_done` read the registry: each task shows once, under the
  branch that owns it, and its implementer is sent to that branch's worktree.

**Task status**
- A task is `not-started`, `working`, `work-complete`, `reviewing`, `fixing` or `complete`. It is
  complete only once the review gate of its branch passed, or its pull request merged.
- The status is read from evidence, never stored or written by an agent: the tick, the running
  agents and the gate. A tick in `plan.md` means work-complete: the lead verified its done-when.
- A step may start when the steps it depends on are ticked. A task on another branch may start
  only when the tasks it depends on are complete.
- An implementer sent back to a step shows on that step, whatever the message to it names.

**Stages**
- Plan, Build, Ship, Green, Review and Merged show per branch and for the whole plan, read
  from evidence: ticks, gate pass, PR state, CI, open bot threads, the merge.
- Handoff is refused until every PR is green, cleanup until every PR is merged.
- Handoff posts a summary to Needs you: each PR, what it holds, its deferred findings.
- Cleanup removes the plan's worktrees, local branches and records and ends the entry. It
  never removes a worktree with uncommitted changes or commits that were not merged.

**Project config and implementer commits**
- `.claude/workflow.toml` is optional, and everything works without it.
- It holds only what is stable and cannot be read from the repository. The base branch is not in it:
  each stack names its own base, and the default is origin's default branch at that moment.
- It is read from the base checkout, never a task worktree, so an implementer cannot change the
  check it is held to. A malformed file is reported with its line, never half-read.
- `/work setup` has the lead read the project first, then ask only about gaps and conflicts,
  in Needs you, with the detected value first and its evidence shown.
- The lead never writes the file. `write_config`, usable only while setup runs, fills defaults,
  runs the commit check once, and writes the file with a comment on each field.
- An implementer may commit in its own worktree. With `checks.commit` set, the mod runs it first
  and refuses the commit when it fails. Amending, pushing and everything else stay limited.

**Needs you**
- Sections: Decisions, Questions, Notifications. Items added by other mods (forge grant
  requests) are a follow-up issue, filed at handoff.
- Nothing in Needs you asks about opening a pull request: `open_pr` asks the person itself, with
  the title and body in view. The "Ready to ship" item is gone.

**Gate**
- A row starts `open` (`needs-decision` when manual) and becomes `fixed` only through `decide`.
- A row is matched to the same finding in a later review, following its line as the code moves. A
  different finding of the same rule in the same file gets its own row.
- A rule that cannot apply is reported `not-applicable` and never becomes a row.
- A gate without findings passes on `open` then `close`.
- The person's answer in the dialog counts for the gate row it names. An answer the agent
  supplied itself never does.

**Watcher**
- Tells automated reviewers from people, knows which review threads are resolved, reports each
  failing check by name, and reports merge conflicts and a stack base that moved.

**Probe left from #24**
- Seen live: an agent started by `run_tasks` has an ID, its report reaches the lead, and its
  row shows in the Tasks tab.

## Approach

**Why the lead asked in the wrong place.** Three causes, each checked in the code:

1. `workflow:plan` says to "ask it all in one message", and `workflow:implement` says "stop and
   ask". Neither names Needs you. Only `workflow:orchestrate` does, for questions asked "without
   blocking work".
2. `ask_user` describes itself as a way to leave a question "without stopping", which reads as a
   side channel, not as *the* way to ask.
3. The rule lives in skills. Before one is loaded, or after a compaction, nothing states it.

T4 answers them in that order. The mod does not check how a turn ended: instructions only, as
decided. It sits right after the registry in the stack, because config
setup, planning and handoff all ask through it.

**Skill layers.**

| Skill | Layer | Holds |
|---|---|---|
| `workflow:orchestrate` | driving subagents | where rules come from, how to ask, tiers, briefs, waves, judging reports, verifying |
| `workflow:plan-first` | flow | understand, plan, approval, build in waves, gate, PRs, green, the person's review, cleanup |
| `workflow:act-first` | flow | goal and done-when, branch, build, gate, PR, green, the person's review, cleanup |

A flow says what happens next and leaves every "how do I run this agent" to `orchestrate`. The plan
format and the rules for writing tasks move to `plan-first/references/plan-format.md`, read only while
planning. `review`, `review-gate` and `watch-pr` stay as they are, used by both flows. The old
names go without an alias, and every mention in the other plugins is updated in the same PR.

In act-first the lead may make a small edit itself, and keeps any notes or plan of its own in
`.tasks/`. Anything larger goes to an implementer with an
inline brief, as `orchestrate` describes today.

**Registry.** One module, `items/registry.ts`, owns the store key `workflow:items:<repo>`,
written with `updateStore` like the gate answers. Agents cannot write that store. An item is a
plan or an act, so the two modes share worktrees, stages and cleanup.

**`## Stacks`** is the source of truth for branches. `**Branch:**` stays and names the bottom
branch, so a plan without the section reads as one stack of one branch:

```markdown
## Stacks

- **Stack 1**: base `master`
  1. `fix/workflow/42-gate-rows`: T1
  2. `feat/workflow/42-plan-registry`: T2, T3
- **No branch**: T10
```

A stack whose header names no base uses `origin`'s default branch. `**No branch**` lists tasks that
change no code.

**`work` tool.** Actions `draft`, `ready`, `approve`, `branch`, `start` (act-first), `handoff`, `cleanup`. It runs git
with its working directory set to the worktree, so the lead never needs `cd`. `approve` takes
the person's answer from the mod's store, keyed by the digest of the text they were shown, the
way `gate decide` already works. "Let the agent decide" never approves a plan.

**Task status.** One pure function, `taskStatus(facts)` in `items/status.ts`, and every view and
`run_tasks` use it. The first line that holds wins:

| Status | When |
|---|---|
| `fixing` | the gate is `fixing` or `blocked` and one of its open rows is in the unit's files, or the unit's agent runs while the gate is open |
| `reviewing` | a reviewer runs on the branch, or its gate is open |
| `working` | not ticked, and the unit's agent or the agent of one of its steps runs |
| `complete` | ticked, and the branch's last gate passed or its pull request merged |
| `work-complete` | ticked |
| `not-started` | none of these |

The first two lines need a ticked unit. Ticking on a pass instead would change `plan.md` after the gate reviewed it, and `open_pr` would
refuse, so the tick keeps its meaning and the gate adds the rest. What a unit waits for (`after T1`,
`waiting on you (2)`, `blocked`) is a detail beside the status, not a status.

**Plan commits.** The first stack carries the plan file. Committing it when a branch's last
unit is ticked, and not right before the push, matters: a commit after the gate passed
would change the reviewed files and make `open_pr` refuse.

**Project config.** A strict TOML subset: flat `[table]` headers, `key = value` with strings,
string arrays, integers and booleans, and `#` comments. The engine offers no parser, so the mod
carries this one behind `parseConfig(text): Config | ConfigError`.

```toml
version = 1

[checks]
commit = ""                # default: none, and done-when is the check
```

The base branch was in an earlier draft and is gone: it changes often and would go stale here. The
issue tracker is gone too, since nothing reads it yet. The format has room for it later.

`checks.commit` runs through `sh -c` in the task worktree, trusted like a justfile because it comes
from the base checkout.

**Gate matching.** The gate already stores the git tree it reviewed. `git diff -U0` between
that tree and the new one says where each old line went. A row and a finding match when rule and file
are equal and either the text is the same or the finding is within 3 lines of where the row's
line moved to. Matching is one to one, nearest first. A wrong miss is harmless: the finding
still gets a row of its own.

**No ship item.** A passed gate puts "Ready to ship" in Needs you, and `open_pr` then asks again.
One ask is enough, and `open_pr`'s shows what will be published, so the item goes. That also ends
its race with the forge read, which kept it listed after the pull request was open.

**Ready for a native backend.** The backend is meant to move later to a native process with its state
in SQLite, leaving only the UI in TypeScript. That is out of scope, but the new code is shaped for it:
pure logic never touches `$`, each kind of state has one module that reads and writes it, and views
read only the board.

**Order.** gate → skill layers → registry → asking and inbox → Tasks tab → config → implementer commits →
watcher → stages. Each branch builds and passes its gate alone, and skill changes ship with the
code they describe.

**Compatibility.** Old plans, gate records and questions files stay readable. Store keys are new.

## Stacks

- **Stack 1**: base `master`
  1. `fix/workflow/42-gate-rows`: T1
  2. `refactor/workflow/42-skill-layers`: T2
  3. `feat/workflow/42-work-registry`: T3
  4. `feat/workflow/42-work-tool`: T11
  5. `feat/workflow/42-asking-and-inbox`: T4
  6. `feat/workflow/42-tasks-from-registry`: T5
  7. `feat/workflow/42-project-config`: T6
  8. `feat/workflow/42-implementer-commits`: T7
  9. `feat/workflow/42-pr-watcher`: T8
  10. `feat/workflow/42-work-stages`: T9
- **No branch**: T10

## Rules check

- GENERAL-1: each stage handles no PR, no CI, and a PR closed without merging.
- GENERAL-2: a failed git or forge call comes back as a refusal with its cause. Cleanup lists what
  it left.
- GENERAL-5: registry writes go through `updateStore`, which retries on a version change.
- GENERAL-6: stages, sections, actions and dispositions are unions.
- GENERAL-7: git gets argv lists; branch names pass `git check-ref-format --branch`; a slug is
  `[a-z0-9-]+`. The one shell string is `checks.commit`, from the base checkout.
- GENERAL-13 to -17: house style; `inbox/collect.ts` (252 lines), `tasks/tool.ts` (262) and
  `gate/tool.ts` (257) get new modules beside them instead of growing.
- GENERAL-18 (manual): every step names its tests.
- GENERAL-21 (manual): new disposition `open`, new status `not-applicable`, new `## Stacks` and
  config format are additive. `workflow:plan` and `workflow:implement` are removed without an
  alias. Decided with the user in this plan.

## Files to touch

- `gate/`, `records.ts`, `findings/`, `plan.ts`, `local.ts`, `state.ts`, `forge.ts`, `limits.ts`,
  `register.tsx`, `tasks/`, `inbox/`, `ship/`, `watch/`, `view/`
- new `items/`, `config/`
- `types/index.d.ts`, `skills/*/SKILL.md`, new `skills/setup/SKILL.md`, `README.md`
- `plugins/issues/skills/*/SKILL.md`, `plugins/pulls/skills/debug-ci/SKILL.md`
- `plugins/rules/agents/*.md`, `plugins/rust-core/agents/reviewer.md`
- tests in `tests/`

## Open questions

- **Does act-first work need the review gate before its pull request?** (user) Answered:
  yes, the same gate as plan-first. The only difference between the modes is planning ahead.
- **What does the mod do when the lead ends a turn on a question it never put in Needs you?** (user)
  Answered: no check, instructions only.
- **Does the config hold the integration branch?** (user) Answered: no, it changes too often.
- **How are the skills split?** (user) Answered: orchestrate at the bottom, plan-first and act-first on top.
- **Which command runs before an implementer's commit?** (user) Answered: `checks.commit` of an
  optional config made by `/work setup`; without it, done-when is enough.
- **How much of the inbox goes into #42?** (user) Answered: the sections only.
- **Does `workflow:plan` get the interview guidance?** (user) Answered: yes, and the inbox is
  preferred over the dialog for most questions.
- **How many PRs?** (user) Answered: 8, as drafted. The skill layers add a ninth, which is docs only.

## Tasks

Every step is also done only when `claude plugin test plugins/workflow` passes. Each names the
test file that proves it.

- [x] **T1 — Gate rows that match the work** (GENERAL-1, GENERAL-6, GENERAL-21) — done when: the
  five Gate criteria each have a passing test
  - [x] **T1.1 — Contract: the new words** — tier: junior; files: `records.ts`,
    `tests/gate-model.test.ts`; adds: `Disposition` gains `'open'`, `ResultStatus` gains
    `'not-applicable'`, `FindingStatus = Exclude<ResultStatus, 'pass' | 'not-applicable'>`, and the
    matching entries in `DISPOSITIONS` and `STATUSES`; done when: a stored row with `open` and
    a result with `not-applicable` read back unchanged, and old records still read
  - [x] **T1.2 — Ledger rules and matching** — tier: standard; depends on: T1.1; files:
    `gate/model.ts`, `gate/open.ts`, `gate/decide.ts`, `gate/verify.ts`, `gate/tool.ts`, new
    `gate/match.ts`, `tests/gate-match.test.ts`, `tests/gate-verify.test.ts`,
    `tests/gate-decide.test.ts`, `tests/gate.test.tsx`; adds: `parseHunks(diff: string):
    Map<string, Hunk[]>`, `movedTo(hunks: readonly Hunk[], line: number): { from: number; to:
    number }`, `matchRows(rows, findings, hunks): Map<string, number>` (row ID to finding index);
    tests: same rule and file at another place → new row, old row `resolved`; 10 lines added above
    → same row; reworded text on the moved line → same row; no line on either side → matched only
    when each is the only one; failing row starts `open`; `close` with an `open` row → refused,
    naming it; no rows, `open` then `close` → `pass`; done when: `gate-match` and the gate
    tests pass
  - [x] **T1.3 — Reviewers can say "does not apply"** — tier: junior; depends on: T1.1; files:
    `findings/model.ts`, `tests/findings.test.tsx`, `plugins/rules/agents/reviewer.md`,
    `plugins/rules/agents/security-reviewer.md`, `plugins/rust-core/agents/reviewer.md`,
    `skills/review/SKILL.md`, `skills/review/references/records.md`; `not-applicable` joins the
    report schema and counts as covered for `verify`. The agents' text says: use it for a rule with
    nothing to check in this change, and leave out a rule another reviewer owns; tests: a
    `not-applicable` result → no row, nothing in the work order; done when: `findings` passes
  - [x] **T1.4 — A dialog answer counts for its row** (GENERAL-7) — tier: standard; depends on:
    T1.1; files: new `gate/dialog.ts`, `gate/register.ts`, `skills/review-gate/SKILL.md`,
    `tests/gate-dialog.test.tsx`; a `tool.call` hook on `AskUserQuestion` finds questions that open
    with `Gate row <id> in <branch>` and settles the matching Needs you item through `settle` in
    `inbox/answers.ts`. It reads the answers from the result only, and ignores a subagent's call and a
    call whose input already held `answers`; tests: answered → `decide` accepts; dismissed →
    still waiting; prefilled `answers` → still waiting; other branch → untouched; done when:
    `gate-dialog` passes
  - [x] **T1.5 — Show `open` rows** — tier: junior; depends on: T1.1; files: `gate/markdown.ts`,
    `view/review.tsx`, `view/shared.tsx`, `tests/gate-markdown.test.ts`; tests: two open and one
    fixed → the summary counts them apart; done when: `gate-markdown` passes
- [x] **T2 — Skills in two layers** (GENERAL-17, GENERAL-21) — depends on: T1; done when:
  `grep -rnE 'workflow:(plan|implement)([^a-z-]|$)' README.md plugins` finds nothing, and
  `claude plugin validate` passes for each plugin touched
  - [x] **T2.1 — orchestrate, plan-first, act-first** — tier: standard; files:
    `skills/orchestrate/SKILL.md`, new `skills/plan-first/SKILL.md`,
    `skills/plan-first/references/plan-format.md`, `skills/act-first/SKILL.md`; removes `skills/plan/`,
    `skills/implement/`; moves text as the table under Approach says, and changes no behaviour of the
    planned flow; each description says when it applies, so a request picks one flow: plan-first by default,
    act-first for "just do it" and one-PR changes with nothing to design; done when: every section of the
    two removed skills is found in exactly one new place, no rule is stated in two skills, and
    both flows also work without the mod
  - [x] **T2.2 — Everyone who names the old skills** — tier: junior; files: `README.md`,
    `view/tasks.tsx`, `skills/review-gate/SKILL.md`, `plugins/issues/skills/breakdown-issue/SKILL.md`,
    `plugins/issues/skills/create-issue/SKILL.md`, `plugins/issues/skills/issue/SKILL.md`,
    `plugins/pulls/skills/debug-ci/SKILL.md`; `workflow:plan` becomes `workflow:plan-first`,
    `workflow:implement` becomes `workflow:plan-first`, and `debug-ci` offers its fix through
    `workflow:act-first`; the README table gets one row per skill; done when: T2's grep finds
    nothing in these files
- [x] **T3 — The registry's parts** (GENERAL-2, GENERAL-5, GENERAL-7) — depends on: T2; done when: the
  tests of T3.1 to T3.5 pass and `parseStacks` reads this plan, its `**Branch:**` line aside
  - [x] **T3.1 — Contract: item types** — tier: junior; files: new `items/model.ts`; adds:
    `WorkBranch = { name: string; tasks: string[]; worktree: string | null; pull: number | null }`,
    `Stack = { name: string; base: string; branches: WorkBranch[] }`, `PlanItem = { kind: 'plan';
    session: string; slug: string; draft: string; issues: string[]; stacks: Stack[]; approved: {
    digest: string; at: string } | null; handedOffAt: string | null }`, `ActItem = { kind: 'act';
    session: string; goal: string; issues: string[]; base: string; branch: WorkBranch; handedOffAt:
    string | null }`, `WorkItem = PlanItem | ActItem`, `itemId(item)`, `WORK_ACTIONS` and `WorkAction`;
    done when: the plugin's types check
  - [x] **T3.2 — Read `## Stacks`** — tier: junior; depends on: T3.1; files: new
    `items/stacks.ts`, `tests/items-stacks.test.ts`; copy: `plan.ts` `questionSection` and
    `bullets`; adds: `parseStacks(text: string, defaultBase: string): Stack[] | string` (the string says what is
    wrong);
    tests: the example above → one stack, two branches; two stacks → both; no section → one branch
    from `**Branch:**`; section inside a code fence → ignored; a task under two branches, an
    unknown task, a task under none → each refused by name; done when: `items-stacks` passes
  - [x] **T3.3 — Freeze check** — tier: junior; depends on: T3.1; files: new `items/freeze.ts`,
    `tests/items-freeze.test.ts`, `plan.ts` (exports `FENCED`); adds: `frozenPart(text: string): string` (tick marks blanked,
    `## Deviations` to the next heading removed, fenced text kept) and `isAllowedEdit(approved:
    string, next: string): boolean`; tests: tick and untick → allowed; text under Deviations →
    allowed; changed criterion, new task line, a second `## Deviations` heading → refused; done
    when: `items-freeze` passes
  - [x] **T3.4 — Registry store** — tier: standard; depends on: T3.1; files: new
    `items/registry.ts`, `tests/items-registry.test.ts`; copy: `decisions.ts` `keepGateAnswers`;
    adds: `itemsIn($, repo)`, `planOf($, repo, session)`, `changeItem($, repo, id, change)`,
    `endItem($, repo, id)`, where `id` is `itemId` of the item; tests: two sessions → two entries; a write by another session in
    between → both kept; broken stored value → empty; done when: `items-registry` passes
  - [x] **T3.5 — Worktree and plan commit** (GENERAL-7) — tier: standard; depends on: T3.1; files:
    new `items/git.ts`, `tests/items-git.test.ts`; copy: `ship/command.ts` for argv and
    `record-files.ts` `capture`; adds: `addWorktree($, repo, branch, base)` (beside the project,
    `/` as `+`, no upstream) and `commitPlan($, worktree, slug, text)` (only that path); tests:
    branch exists → checked out, not recreated; bad branch name → refused; other staged files → not
    in the commit; unchanged plan → no commit; done when: `items-git` passes
- [x] **T11 — The work tool and the freeze** (GENERAL-2, GENERAL-5, GENERAL-7) — depends on: T3; done
  when: one test walks draft → ready → person approves → worktree exists with the plan committed → a
  forbidden edit is refused
  - [x] **T11.1 — The `work` tool, approval and the hooks** — tier: senior (joins store, git,
    inbox and the freeze, and only the person may approve); depends on: T3;
    files: new `items/tool.ts`, `items/checks.ts`, `items/actions.ts`, `items/review.ts`, `items/guard.ts`,
    `items/register.ts`, `register.tsx`, `inbox/collect.ts`,
    `inbox/answers.ts`, `tasks/plan-path.ts`, `tests/items-tool.test.tsx`; actions `draft`, `ready`,
    `approve`, `branch`, `start`; tests: `start` with a plan active → allowed, with its own worktree; on
    a protected branch name → refused; base left out → origin's default branch; a second plan before Review → refused; `approve` with no answer, or
    after the draft changed → refused; "let the agent decide" → not an approval; Write and Edit that
    break the freeze → refused; done when: `items-tool` passes
  - [x] **T11.2 — Skills: the lead stays at the base** — tier: standard; depends on: T11.1; files:
    `skills/orchestrate/SKILL.md`, `skills/plan-first/`, `skills/act-first/SKILL.md`, `README.md`;
    "Branch and worktree" in `orchestrate` and "Pick the branch and checkout" give way to the `work`
    tool, with the `git worktree` commands kept for work without the mod, and the plan format gains `## Stacks`; "Understand the request" becomes:
    read first, then ask only gaps and conflicts, detected answer first with its evidence; a fix-up goes
    under Deviations, since the plan is frozen; act-first says how its branch becomes a plan's; the
    descriptions of the two flows open with when to use them, in plain words (the other skills follow in
    T9.5); done
    when: none of the three mentions `EnterWorktree`,
    and both flows still work without the mod
- [x] **T4 — Asking the person, and a sectioned Needs you** (GENERAL-2, GENERAL-6) — depends on: T11;
  done when: all criteria under "Asking the person" and "Needs you" have a passing test or, for skill
  text, a search that finds no other instruction
  - [x] **T4.1 — One section on how to ask** — tier: standard; files:
    `skills/orchestrate/SKILL.md`, `skills/plan-first/SKILL.md`, `skills/act-first/SKILL.md`,
    `skills/watch-pr/SKILL.md`, `skills/review-gate/SKILL.md`; the section says what
    goes where, as the criteria under "Asking the person" list it (Needs you, the dialog, and what
    the mods ask by themselves); one `ask_user` call per question, options with the recommended one
    first, context that stands alone; the lines about "Ready to ship" go; a reply never ends on a question; nothing left to do → end the turn, the
    answer starts the next; without the mod, ask in the chat; done when: `grep -rniE
    'stop and ask|in one message|ask the user' skills` finds only lines that point to the section
  - [x] **T4.2 — The standing instruction and the tool's own words** — tier: junior; files: new
    `inbox/standing.ts`, `inbox/register.tsx`, `tests/asking.test.tsx`; a `prompt.compose` hook adds
    one `session` section `workflow:asking`, at most 60 words and always the same, last in the list;
    the `ask_user` description opens with "Ask the person a question"; its failure text names
    AskUserQuestion; tests: the section is there once, after what `next` answered; done when:
    `asking` passes
  - [x] **T4.3 — Every question is saved** — tier: standard; files: `inbox/questions.ts`,
    `inbox/store.ts`, `local.ts`, `tests/questions-files.test.tsx`; a question without a worktree
    goes to the base checkout's questions file; tests: asked without a worktree → in the file, and back
    after a restart with the same number; next one after the restart → a higher number; base not a
    repository → kept in memory, and the reply says so; done when: `questions-files` passes
  - [x] **T4.4 — Sections** — tier: standard; files: new `inbox/sections.ts`, `view/inbox.tsx`,
    `tests/inbox-layout.test.tsx`; adds: `Section = 'decisions' | 'questions' | 'notifications'` and
    `sectionOf(kind: InboxKind): Section`; tests: one item of each kind → three headings in order
    with counts; an empty section → no heading; done when: `inbox-layout` passes
  - [x] **T4.5 — No "Ready to ship" item** — tier: standard; depends on: T4.4; files:
    `inbox/collect.ts`, `inbox/yolo.ts`, `inbox/sections.ts`, `tests/ready-to-ship.test.tsx`,
    `README.md` (the **Needs you** row); removes `shipItems`, the `ship` kind and its shorthands; tests: gate passed and no pull request → no
    item and no notice; done when: `ready-to-ship` passes and nothing names the `ship` kind
  - [x] **T4.6 — A blocked gate tells the person** — tier: standard; depends on: T4.5; files:
    `gate/register.ts`, `gate/tool.ts`, `inbox/collect.ts`, `tests/gate-blocked.test.tsx`; a gate that
    closes `blocked` puts one item under Notifications, naming the branch and its open rows, and
    notifies once; the item goes when a new gate is opened; tests: closed `blocked` → one item and one
    notice; closed `pass` → none; opened again → gone; done when: `gate-blocked` passes
  - [x] **T4.7 — An answer is given once** — tier: standard; files: `gate/tool.ts`, `decisions.ts`,
    `inbox/collect.ts`, `tests/gate-answers.test.tsx`; the person's answer to a manual review finding,
    "let the agent decide" included, counts for the gate row made from that finding, read from the
    mod's own store and not from `decisions.json`; tests: answered before the gate opens → the row is
    not asked again and `decide` takes it; the finding reads differently → asked; an answer only in
    `decisions.json` → asked; done when: `gate-answers` passes
  - [x] **T4.8 — What T11's review left** (GENERAL-8, GENERAL-16, GENERAL-17) — tier: standard; files:
    `record-files.ts`, `checks/`, `README.md` (the line that runs the check), `tests/items-kit.ts`,
    `tests/items-approval.test.tsx`, `tests/items-guard.test.tsx`, `tests/record-files.test.ts`;
    `commonDirOf` also answers one absolute path with git before 2.31, which echoes `--path-format`
    and prints a relative path; the freeze test of `checks/real-git.ts` moves to a file of its own
    with the shared part in a kit; `put()` moves to `tests/items-kit.ts` and replaces `write()`; tests:
    a reply the old way → the same absolute path; two repositories → different ones; done when: the
    tests and both real-git files pass
- [x] **T5 — Tasks from the registry** (GENERAL-1, GENERAL-17; its PR closes #48) — depends on: T4; done when: a plan
  with three branches shows each task once, and `run_tasks` sends each unit to its own worktree
  - [x] **T5.1 — Items on the board** — tier: standard; files: `state.ts`, `local.ts`, `plan.ts`,
    `inbox/collect.ts`, `tests/local.test.tsx`, `tests/fixtures.ts`; adds: `BoardItem = { item:
    WorkItem; progress: PlanProgress | null; isMine: boolean }` (null for an act) and `board.items`; a checkout outside every
    registered plan still finds one by its `**Branch:**` line, compared whole and outside fences;
    tests: `feat/x` does not find the plan of `feat/x-y`; open questions of a plan show once;
    done when: `local` passes
  - [x] **T5.2 — `run_tasks` and `task_done`** — tier: standard; depends on: T5.1, T5.4; files:
    `tasks/tool.ts`, `tasks/waves.ts`, `tasks/target.ts`, `tasks/brief.ts`, `tests/tasks-tool.test.tsx`,
    `tests/tasks-paths.test.tsx`, `tests/tasks-waves.test.ts`; with no `plan` given they use the
    session's plan, found through the registry and not by its `**Branch:**` line, which is frozen and
    names the bottom branch in every copy; a unit runs in the worktree of the branch that owns its task; a unit whose branch
    has no worktree yet → refused, naming `work branch`; not approved → refused; a dependency on
    another branch that is ticked but not complete → the unit waits, and the reply says for which
    review; a dependency on the same branch needs only its tick; the last tick of a branch in the first
    stack calls `commitPlan`; done when: the three test files pass
  - [x] **T5.3 — The Tasks tab** — tier: junior; depends on: T5.1, T5.4; files: `view/tasks.tsx`,
    `tests/tabs.test.tsx`; per plan: slug and count of complete tasks, then each stack's branches with
    their tasks; another session's plan is dimmed under "Other sessions"; each row ends with its
    status from `taskStatus` and its details, marks `not-started` `○`, `working` `●`, `work-complete`
    `◐`, `reviewing` `◎`, `fixing` `●`, `complete` `✓`; the agent's line shows under any unit whose
    agent runs, ticked or not; the Review line counts branches whose gate passed; tests: one row per
    status, the dimmed plan, and a ticked step whose agent runs; done when: `tabs` passes
  - [x] **T5.4 — Task status and resumed agents** (#48; GENERAL-6) — tier: standard; depends on: T5.1;
    files: new `items/status.ts`, `runs.ts`, `register.tsx`, new `tests/items-status.test.ts`, new
    `tests/runs.test.tsx`, `skills/orchestrate/SKILL.md`, `skills/plan-first/references/plan-format.md`;
    adds: `TaskStatus`, `TaskFacts`, `taskStatus(facts: TaskFacts): TaskStatus`; an `agent.spawn` with
    `resume` keeps the label and checkout of that agent's earlier run, also when the run was already
    forgotten; the skills say what a tick means and when the next task may start; tests: each line of
    the status table, and their order; a gate that passed and was opened again → `reviewing`; merged
    with the gate records gone → `complete`; resume with a message naming only `T1` → still `T1.2`;
    done when: `items-status` and `runs` pass
- [x] **T6 — Project config and the setup flow** (GENERAL-2, GENERAL-6, GENERAL-21) — depends on:
  T4; done when: `/work setup` in a test project ends with a file that `parseConfig` reads back
  - [x] **T6.1 — Parser** — tier: junior; files: new `config/toml.ts`, `tests/config-toml.test.ts`;
    adds: `parseToml(text: string): Map<string, Map<string, TomlValue>> | { line: number; problem:
    string }`; tests: the example → its values; `#` inside a string → kept; `[[x]]`, dotted key,
    multi-line string, repeated key, unclosed quote → refused with the line; done when: `config-toml`
    passes
  - [x] **T6.2 — Model, defaults, rendering** — tier: junior; depends on: T6.1; files: new
    `config/model.ts`, `tests/config-model.test.ts`; adds: `Config`, `ConfigError`,
    `parseConfig(text)`, `withDefaults(given, detected)`, `renderConfig(config)`; tests: rendered
    then parsed → equal; no `commit` → no check; unknown key → named with its line; version 2 → refused; done when:
    `config-model` passes
  - [x] **T6.3 — Setup flow and `write_config`** — tier: standard; depends on: T6.2; files: new
    `config/setup.ts`, `config/store.ts`, `register.tsx`, `types/index.d.ts`, new
    `skills/setup/SKILL.md`, `tests/config-setup.test.tsx`; a `tool.list` hook hides the tool
    outside the flow, and the tool refuses on its own too; the skill asks through T4.1's
    section; tests: called outside the flow → refused; check fails → refused with its output, nothing
    written; written → flow over; an agent's Write to the file → refused; done when: `config-setup`
    passes
- [x] **T7 — Implementer commits in its own worktree** (GENERAL-7) — tier: senior (it loosens a
  security limit, and how long a hook may wait for a build has to be found out first); depends on:
  T5, T6; files: `limits.ts`, new `tasks/commit-check.ts`, `register.tsx`,
  `skills/orchestrate/SKILL.md`, `plugins/workflow/agents/`, `tests/commit-check.test.tsx`,
  `tests/limits.test.ts`; tests: `git commit -m` in its own worktree, check passes → runs; fails →
  refused with the output; no config → runs; another worktree, `--amend`, `--no-verify`, `-a`, a
  chained command → limited as today; the check file changed in the task worktree → no effect; done
  when: both test files pass
- [x] **T8 — Watcher: bots, threads, checks, conflicts** (GENERAL-1, GENERAL-2) — depends on: T4;
  done when: recorded answers of GitHub and Forgejo give the same events for the same story
  - [x] **T8.1 — Contract: what a snapshot holds** — tier: junior; files: `watch/model.ts`,
    `watch/files.ts`, `tests/watch-model.test.tsx`; adds: `Activity.isBot: boolean`,
    `Activity.thread: { id: string; isResolved: boolean } | null`, `Head.checks: { name: string;
    state: CiState }[]`, `Head.isConflicted: boolean | null`, `Head.base: string`, and the changes
    `conflict` and `base-moved`; an old ledger still reads; done when: `watch-model` passes
  - [x] **T8.2 — GitHub** — tier: standard; depends on: T8.1; files: `watch/github.ts`, `github.ts`,
    `tests/watch-github.test.tsx`; threads through GraphQL `reviewThreads`, bots by `user.type`;
    tests: resolved thread, bot review, two checks with one failing, `CONFLICTING`, `UNKNOWN` → null;
    done when: `watch-github` passes
  - [x] **T8.3 — Forgejo** — tier: standard; depends on: T8.1; files: `watch/forgejo.ts`,
    `forgejo.ts`, `tests/watch-forgejo.test.tsx`; tests: the same story; what the server does not say →
    null, never a guess; done when: `watch-forgejo` passes
  - [x] **T8.4 — Events and the skill** — tier: standard; depends on: T8.2, T8.3; files:
    `watch/watcher.ts`, `ship/register.ts`, `skills/watch-pr/SKILL.md`, `tests/watch.test.tsx`; the
    wake text names the failing checks and tells bots from people; `open_pr`'s answer and the skill
    say to start watching the pull request without asking; tests: conflict → one event, not one per poll; base
    moved → one event; done when: `watch` passes
- [x] **T9 — Stages, handoff and cleanup** (GENERAL-1, GENERAL-2, GENERAL-4) — depends on: T5, T8;
  done when: one test walks a plan of two branches from Plan to Merged and cleanup
  - [x] **T9.1 — Derive the stage** — tier: standard; files: new `items/stages.ts`,
    `tests/items-stages.test.ts`; adds: `Stage = 'plan' | 'build' | 'ship' | 'green' | 'review' |
    'merged'`, `BranchFacts`, `branchStage(facts: BranchFacts): Stage`, `planStage(stages: readonly
    Stage[]): Stage` (the earliest); tests: one per stage; no CI and no open bot thread → counts as
    green; PR closed without merging → back to ship; done when: `items-stages` passes
  - [x] **T9.2 — Handoff and cleanup** — tier: senior (it deletes worktrees and branches); depends
    on: T9.1; files: new `items/finish.ts`, `items/tool.ts`, `inbox/collect.ts`,
    `tests/items-finish.test.tsx`; a branch is deleted only when its PR is merged and the PR's head is
    the local head; an approved plan can be given up, and one whose session is gone can be taken over,
    each only by the person's answer; the approved text leaves the store with the entry; tests: one red
    PR → handoff refused, naming it; a plan given up or taken over without that answer → refused; dirty worktree, unmerged commit →
    left in place and listed; all merged → worktrees, branches, records and entry gone; done when:
    `items-finish` passes
  - [x] **T9.3 — The Work tab and the band** — tier: standard; depends on: T9.1; files:
    `view/work.tsx`, `view/band.tsx`, `view/shared.tsx`, `tests/tabs.test.tsx`; plan, stage, stacks,
    then each branch with its PR, CI and runs; act-first items under it; other checkouts below; done when: `tabs` passes
  - [x] **T9.4 — Skills and docs for the whole flow** — tier: standard; depends on: T9.2; files:
    `skills/plan-first/SKILL.md`, `skills/act-first/SKILL.md`, `skills/watch-pr/SKILL.md`, `README.md`;
    done when: both flows read from start to cleanup without a step the mod does not support
  - [x] **T9.5 — Skills found from plain text** — tier: standard; depends on: T9.4; files: the
    `description` of every skill in `plugins/{workflow,forge,issues,pulls,rules}`, the lines that tell the
    person to run a skill (`create-issue`, `breakdown-issue` "Done"), new `plugins/workflow/evals/`; each
    description opens with when to use it; the evals hold plain prompts, with the skill each one
    should load, and a few that should load none; done when: `claude plugin eval plugins/workflow` loads
    the right skill for each prompt, and the PR body holds the result before and after
- [x] **T10 — Live probe** — depends on: T5; done by the lead, no code; done when: one `run_tasks`
  agent showed its ID, its report and its Tasks row in a live session
- [ ] **Review** — `workflow:review` passes on each branch of the stack

## Deviations
- **T1:** `close` from `verifying` with rows still not addressed gives `blocked` instead of a refusal, so
  a gate can end. `verify` runs even when git cannot diff the trees, with the older rule-and-file
  matching. The row logic sits in `gate/follow.ts` and the diff parser in `gate/hunks.ts`.
  `review.json` and `gate.json` are written as version 2, and version 1 is still read (decided in the
  gate, F17). Pairing goes beyond "same text or within 3 lines": a `not-checked` finding keeps every
  live row of its rule open, a row put aside stands for at most one finding, and a resolved row takes
  a manual line that comes again. `close` is refused on a gate without rows once the review holds a
  finding. `tests/gate-follow.test.ts` samples small ledgers against small reviews. The review still
  found cases where a new finding is paired with the wrong row; the person deferred them to #50.
- **T5.4** is new (#48): while T1 was being reworked after its review, the Tasks tab showed no active
  work. The person then asked for more statuses, with a task complete only once its review passed,
  and chose that the next task in the stack waits for that. T5.2 and T5.3 changed to match.
- **T2.1:** the rule on branches and worktrees was in both flows, so it moved to a section in
  `orchestrate`, which the table under Approach does not list. A one- or two-line edit still needs
  no flow, as before.
- **T8.4:** the person wants every pull request of a plan watched without being asked, so `open_pr`
  no longer says to offer it.
- **T3.1, T3.4:** items are found by `itemId` (a plan's slug, an act's branch) instead of the bottom
  branch, because a draft has no branches yet. `WORK_ACTIONS` gets `handoff` and `cleanup` in T9.
- **T3.2:** `parseStacks` takes the default base, since a plan without the section names none, and
  `**No branch**` was added: without it this plan would be refused for T10.
- **T3.3:** text under `## Deviations` is prose only. A task line, branch, stack or question there
  would be read as part of the plan, so it is refused. This plan's own copies name their branch in
  the `**Branch:**` line, which a plan approved through the mod cannot: it is older than the mod.
- **T3.3:** `plan.ts` holds the one definition of a code fence and of a `**Branch:**` line.
  `tasks/tick.ts`, the freeze and `findPlan` use it, since a plan that two readers read differently
  can be changed for one of them unnoticed. `branchOf` moved there from `tasks/brief.ts`.
- **T3.5:** a mod's tests cannot reach git or the disk, so the user asked for a check with real git
  beside them: `plugins/workflow/checks/real-git.ts`, run by Bun. It also reads this repository's
  own plans with `parseStacks`.
- **T3.5:** `cli.ts` exports `runChecked`, with a timeout, so a refusal holds what git said and a slow
  commit hook is not cut off. A worktree whose folder is gone is refused, not answered.
- **T3:** the sampled gate tests of T1 (`tests/gate-follow.test.ts`) are one test per set, since they
  ran past the time limit on a busy machine.
- **T11** is new: T3 came to about 1300 code lines, so its last two steps (T3.6 and T3.7) became a task
  with a pull request of its own. The stack has ten branches.
- **T11.1:** it starts with three findings left over from T3's review, so `tasks/tick.ts`, `items/git.ts`
  and `checks/real-git.ts` change as well. `registry.ts` gets `requireReadable`: the freeze and the tool
  refuse when the stored plans are of a newer version, while the panels keep reading them as none. Its
  refusals are tested in `tests/items-refusals.test.tsx`, beside `items-tool`.
- **T11.1** after its first review: the tab shows the exact stored text the person approves
  (`view/plan-text.tsx`), and a draft changed after it was shown is withdrawn. Git refs are named in
  full in `ship/facts.ts` too, since a local branch called `origin/<default>` made the short ones
  ambiguous. `plugins/forge` had the same two gaps in its push grants (that, and protected names in
  another case), so it changes with it, in a commit of its own.
- **T11.1** after its second review: the digest recorded at the approval decides which text is frozen
  and committed. `work` refuses in a repository whose main entry is bare, and, like `open_pr`, where
  origin's default branch is not known, so it cannot be used in a repository without an `origin`.
- **T9.2** also covers a plan that is given up, and one whose session is gone: until then, an approved
  plan holds its session's place, and a new session cannot go on with it.
- **T9.5** is new: the person works in plain text and never calls a skill by name.
- **T9.1:** `green` is an open pull request that is being driven to green, and `review` is one that was
  handed off and still is green. What the forge does not say (no CI, threads nobody read, a conflict
  it does not report) counts as green.
- **T9.2:** besides `items/finish.ts` there are `items/{pulls,removal,handover,consent,sessions}.ts`, one
  for each concern. Cleanup records the merge first, then removes the worktree (never forced), lists
  the worktrees again, and deletes the local branch only when it still points at the merged head; the
  entry goes last, so a call that stopped halfway can be made again. Work of another session is taken
  over only when that session is proven to be gone.
- **T9.2:** ignored files in a worktree go with it, and cleanup cannot see another session that works in
  one. The README says so.
- **T9** also fixes what T8's gate deferred: a watch request with an entry that has no usable number or
  branch pauses the watch and is shown, instead of ending it (`watch/files.ts`).
- **T9.2:** cleanup also takes a branch that GitHub rebased while the stack below it was merged: it fetches
  the heads of the merged pull requests and removes the branch only when every local commit has the same
  change in one of them (`items/contained.ts`). `gh stack sync` cannot do this, since it skips merged
  branches. The same change must also have the same author time, which a rebase keeps, and one merged
  commit stands for one local commit. A merge commit, or a change whose surroundings differ, keeps the
  branch.
- **T9.2:** a worktree inside the one to remove keeps it, and an approval to give up or take over work
  counts only for the question as the person saw it.
- **T9.3:** the drawing of the items is its own file, `view/items.tsx`.
- **T9.4** also changes the refusal for a lost approved text in `items/actions.ts`, which now names
  `give-up` as a way out.
- **T9.5:** `claude plugin eval plugins/workflow` loads no skill, since `workflow` depends on `forge` and
  `rules`. The evals run on `plugins` with `--eval-dir workflow/evals` instead; the README has the command.
  All 15 prompts loaded the right skill before and after, one run each, so they guard against a step
  back and do not prove that the new descriptions do better.
- **T9.5:** the descriptions are quoted now. Without quotes YAML takes ` #42` for a comment, and
  `plan-first`'s ended at "work on".
- **T8.4:** the person decided that a grant is their standing yes for everything it covers: the lead
  acts under it and reports, and asks only without one. The request file gets a `done` list for what
  was done. Passing an approval from Needs you on to the forge mod, so that its own prompt does not ask again,
  belongs to the follow-up issue on the inbox contract.
- **T4.5:** the person does not want to be asked about a pull request in Needs you, because `open_pr`
  asks. The step removes the "Ready to ship" item instead of fixing its race.
- **T10** also checks that the standing instruction on asking reaches the lead's prompt and not an
  implementer's.
- **T4.3:** a question without a worktree belongs to the base checkout, so its notification starts with
  that checkout's branch. `inbox/register.tsx` looks the checkouts up first when none are known yet.
- **T4.7:** the matching sits in `gate/carry.ts` and runs after every gate action. After
  its review, an answer counts only for the exact finding the person read (rule, file, line and text),
  the latest answer wins, and `decisions.json` keeps one entry per finding instead of per rule and file.
- **T4.8** is new: the three findings T11's gate deferred (F8, F9, F10).
- **T5.1, T5.2:** a plan has one copy per branch of the first stack, beside its draft. A unit counts as
  ticked when any copy has it ticked, as `work draft` already reads it. `task_done` ticks the copy in
  the worktree of the branch that owns the task. A task of another stack or of **No branch** has none
  there, so it is ticked in the draft, which no gate covers. `run_tasks` reads the plan from the same
  place and still takes `plan` or `worktree` for a plan that is not registered.
- **T5.1:** the board shows a registry it cannot read as none, and now says so once in a toast.
- **T5.3:** a plan that is not registered, such as this one, is still drawn from its checkout, with the
  same statuses. Built by a standard implementer, since that needs judgement.
- **T5:** a unit also counts as merged when it is ticked in the plan on the remote's base branch, read from
  git. Without it a branch's tasks would stop being complete once its worktree is removed, and the next
  branch would wait forever. The base checkout's file is no proof, since an agent may tick there.
- **T5:** a pass counts only while the gate tool wrote it, it reviewed code and it covers the current files,
  as `open_pr` has it. A branch changed after its pass is `work-complete` until it is reviewed again.
- **T5:** `run_tasks` and `task_done` are for the lead: a subagent is refused, and so is a plan another
  session registered. A named plan that is registered takes the same route as no name at all.
- **T5, T9:** a branch of a later stack that is merged and whose worktree is gone keeps its dependents
  waiting, since tasks of a later stack are ticked only in the draft. T9.2 removes the worktrees, so it
  records the merge on the branch first.
- **T5:** the sampled gate tests are split into smaller ones over the same cases, because one ran past its
  time limit whenever the machine was busy.
- **T6, T8:** both start beside T5, because they need only T4. Their branches begin at T4's branch and are
  rebased onto the one below them before their review, so each review covers what will be merged.
- **T8.1:** a snapshot also holds the newest commit of the base branch (`Head.baseCommit`), so new commits
  on a watched branch below count as a moved base; new commits on any other base are not news.
- **T8.3:** Forgejo answers `mergeable: false` for a conflict, a running check, a failed check and a
  draft alike, so a conflict there stays unknown and raises no event. Its API has no account type
  either: only system accounts and logins ending in `[bot]` count as bots.
- **T8.4:** the ledger also keeps how many bot threads are still open (`PullLedger.openBotThreads`),
  because T9 derives "green" from it.
- **T8** after its first review: text from the forge is treated as data. Names are cleaned, shortened and
  quoted before they reach a prompt (`watch/clean.ts`, `watch/wake.ts`), and the skill sends every body on
  stdin. The mod takes a post for its own only when the marker is its last line and the account in use
  wrote it.
- **T8:** the person decided that work asked for by someone without write access waits for their yes, also
  under a grant. The user, people with write access and bots are handled at once. Where the forge does not
  say who may write, the author counts as a stranger. On GitHub the mod asks for each person's real
  permission, since an organization member or collaborator may only be allowed to read.
- **T8:** the person decided on a version number for the stored watch data (`watch/version.ts`): the request,
  the events file and the notices marked as seen. Data without one is the first version. Newer data is
  neither guessed at nor overwritten.
- **T8:** GitHub freezes `baseRefOid` when a pull request is pushed, so the newest commit of the base is
  read from the branch itself, together with the comments: new commits on a base are noticed within ten
  minutes, not within the check of 30 seconds.
- **T8** also mends two things that were wrong before: a wake-up the engine refused (one found by opening
  `/work`) was lost and is now sent at the next check, and new comments that arrive together with the end of
  a pull request are announced beside it.
- **T8** after its second review: a request or events file that cannot be read stops the checks and is
  shown as a problem, with nothing deleted; before, it read as the end of the watch. While a fix waits for
  the person's yes, the skill commits only the files of one that may go.
- **T8:** the person wants the focus on GitHub first, so the gaps left on Forgejo are not worked on now.
- **T8** also changes the forge plugin. `grants/shell.ts` let a command through that bash would go on
  running after the end of a heredoc, which was so before this plan; `grants/book.ts` reads the watch
  request and follows its version.
- **T6.3:** the setup flow opens with `/work setup`, and also when the lead loads the setup skill,
  because the person asks in plain text instead of typing commands. A subagent cannot open it.
- **T6.3:** `write_config` asks the person before it runs the command, showing it whole, unless their own
  Bash rules allow it: the lead can open the setup by itself, and the saved command later runs before
  every implementer commit. The tool joins only at the turn after the setup opened, so the mod wakes
  the lead once when the skill opened it. `parseToml` also answers the line of each key and table.
- **T6.2:** strict refusal of an unknown table, key or version is the compatibility policy: an ignored
  setting could silently drop the check. A new key raises the version.
- **T6.3:** a config reached through a link is refused for reading and writing, since the Write guard would
  not know the file it leads to. With the person's sandbox on, the check runs inside it, in T7 as well.
- **T7:** only `git [-C <worktree>] commit -m … [-- <paths>]` passes, with `-C` in practice, because an
  agent's shell starts in the base checkout. The worktree must be the one its brief names, on an
  unprotected branch; whatever cannot be told stays limited as before.
- **T7** after its first review: an agent can rewrite its worktree's `.git` file or HEAD, so the facts come
  from the repository the board knew when the agent started, and the branch must still be the one it had
  then. Only an agent the lead started itself may commit. `tasks/commit-place.ts` is new and answers where a
  commit lands; `tasks/commit-check.ts` keeps the check and the refusals.
- **T7** after its second review: a commit the mod has no record of is held to what one let through must
  meet. Where the repository is kept apart from its checkout (a submodule, `--separate-git-dir`), an
  implementer's commit is refused even when approved, since there is no config to read the check from.
- **T7** also touches `plugins/forge/skills/grant/SKILL.md`, whose text on the limits would be wrong.
- **T7:** the check runs when the commit is about to run, not while its permission is judged, so once for
  each commit, and for at most 5 minutes. A hook's own 10 seconds do not count the time of a command.
  It checks the files in the worktree, which can be more than the commit holds; the review is the proof.
- **T7:** no grant of the forge mod covers this form of commit yet, so a permission mode that asks about
  Bash still asks for each one. That is a change of the forge plugin, left to a follow-up issue.
- **T7:** implementers may have committed part of the work, so `act-first` and `plan-first` name the
  branch and its base in the scope of the review.
- **T10** also checks `/work setup` and a setup asked for in plain text, since no test can raise
  `tool.list`.
- **T5** also corrects what T4's gate deferred (F15, the text on how `decisions.json` replaces an
  answer) and a blank line git reports at the end of `checks/real-git-kit.ts`.
- **T4.7** is new: in T11's gate the person had already answered a manual finding, and the gate asked
  for the same decision again.
- **T4.6** is new: #45, which T1's pull request (#51) closes, also says that a gate closing `blocked`
  does not notify the person.
- **T4.1:** the person moved the line between the dialog and Needs you: the dialog is for a quick
  choice on what they are talking about, not only for something urgent. Later they listed what the
  lead asks in Needs you at all: plan questions, and questions that do not block the work or follow from
  what was agreed. Manual findings, commits, pushes and pull requests are asked by the mods.
- **T10** found a fault, so it has a branch after all, `fix/workflow/42-lead-gets-reports`, on top of the
  stack. Outside auto mode the engine sends the lead no notice for an agent a plugin started, so the
  reports of `run_tasks` agents were lost. The mod now passes them on itself (`tasks/report.ts`). In
  auto mode the agent hands its report back and nothing changes.
