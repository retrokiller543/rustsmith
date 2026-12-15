# Rare faults in `/work`

**Branch:** fix/workflow/rare-pane-and-attach-faults
**Issue:** #89, #81

> Paths are relative to `plugins/workflow/hooks/work/` unless they start with `types/`, `skills/`,
> `plugins/` or `README.md`.

## Goal

The fifteen faults that the reviews of `/work` deferred into #81 and #89 are fixed, each with a test
that fails without the fix, and the tidying of #81 is done. Nothing new is added to `/work`.

## Acceptance criteria

**#89, the first pull request**
- The pane always draws its tabs, with the reason when its state could not be read.
- After a refused full view, or one the engine ended, the pane shows the tab the person was on, also
  after the plugin reloads.
- Every registered work can be attached by a name that `/work attach` lists, and a watched pull request
  stands with the work it belongs to.
- `/work attach` never says that no work is registered when the registry or the refresh failed.
- `start` or `draft` on a work attaches that work, also when the session holds a newer one.
- A takeover that worked is reported as done, and a question that was saved is not asked again.
- A task whose bold title wraps over two lines is read, started and ticked like any other.
- The three untested paths that #89 names have tests.

**#81, the second pull request**
- A CI status that could not be read shows as `CI ?`, and its pull request does not count as green.
- With more branches than fit, live ones are drawn before merged ones, across all stacks.
- What was read before the forge went down is marked `last read`, on the card and in the band.
- The Workbench always draws its send bar and hints. A text cut there says where it is shown whole.
- `noUnusedLocals` is on and finds nothing.

**Out of scope**
- #83, #82 and #84 (the last two are fixed on a branch of their own), and the 6 errors `tsc` reports
  on `master`.

## Approach

**The pane.** `drawPane` (`pane.tsx`) catches a failed `readPlace`, falls back to the Work tab in the
dock and draws `drawFailed` with the tab bar and the reason. `goTo` (`seats.ts`) reads what is
*drawn* (`readDrawn`) before `forgetDrawn()`, and puts that back when a full view is refused, not what
was stored. That the engine ended a full view (`wasFull`, `panes.ts`) is also kept in `$.state`, so a
reload finds it. A render hook may not write state, so it is written once the drawing is over.

**Names to attach.** An exact work name wins over a branch of other work. Where two works would still be
listed the same, each is listed by what tells them apart, and that form is accepted: more parent
folders (`a/app:csv`, `b/app:csv`) for two repositories, `plan:csv` and `act:csv` within one. Names that
work today keep working.

**Who owns a watched pull request.** The watch knows the worktree of each target. `PullView` carries it,
and the owner is the work that holds that worktree; the branch name decides only when there is no
worktree or it is not on the board. One function answers this for the Work tab and for Needs you
(`inbox/collect.ts`), which asks by branch name too and has the same fault.

**A registry that could not be read.** The board keeps the repositories whose *latest* read failed
(`itemsFailed`), beside `itemsRead`, which keeps its meaning. `/work attach` uses the former.

**Titles over two lines.** Read them, rather than refuse the plan. One function in `plan.ts` finds a task
line with its whole bold text, joining the indented lines below until the bold closes, and the reader,
the file lists, the tick and the freeze all use it. A bold that never closes is named by the check
that runs when a plan is written.

**Unread CI.** `PullRequest.ci` and `PullFacts.ci` get a third kind beside a state and null: `'unread'`.
It is treated as unread threads are today: the stage is marked `?`, the branch does not fold and is
not counted as green. `handoff` reads the forge itself and already refuses when that fails.

**Room in the Workbench.** The engine refuses more than 100,000 characters in a pane. The long texts share a
budget that leaves room for everything else, the send bar and hints first. A text that does not get
its whole part is cut at a block and ends in a line that names where it is whole: the Reader for an
item of Needs you, the Review tab for a finding. The parts that Back and Next turn stay the same in every
view, since their number is kept.

**Checks for every task.** From the worktree's root: `claude plugin test plugins/workflow`,
`claude plugin validate plugins/workflow`, `tsc -p plugins/workflow` (no error beyond the 6 of
`master`), `git diff --check`. While working, `plugins/workflow/checks/some-tests.sh <word>`.

**Live look.** The lead opens each branch in a real terminal before its gate: `/work`, a full view and
back, `/work attach`, and the Workbench with long texts open.

## Rules check

- GENERAL-1, GENERAL-2: every fault here is one of the two; each fix handles the failing or missing
  value where it occurs.
- GENERAL-6: `'unread'` joins the union; no flag beside a null.
- GENERAL-17: one reader of task lines and one owner of a pull request, in place of copies.
- GENERAL-18 (manual): every fix has a test that fails without it.
- GENERAL-21 (manual): nothing stored in files or the registry changes. The state gets one key, kept
  only for the session. Every name `/work attach` takes today still works.

## Stacks

- **Stack 1**: base `master`
  1. `fix/workflow/rare-pane-and-attach-faults`: T1, T2, T3, T4, T5, T6
  2. `fix/workflow/rare-panel-faults`: T7, T8, T9

## Files to touch

- T1 to T6: `pane.tsx`, `panes.ts`, `seats.ts`, `types/index.d.ts`, `scope/{command,model}.ts`,
  `state.ts`, `local.ts`, `register.tsx`, `watch/{model,watcher}.ts`, `view/work-plan.ts`,
  `inbox/{collect,questions,asked}.ts`, `items/{actions,handover,freeze}.ts`, `plan.ts`,
  `tasks/{files,tick,check}.ts`, their tests, `README.md`
- T7 to T9: `state.ts`, `forgejo.ts`, `items/stages.ts`, `view/{work-branches,work-plan,work-item}.ts*`,
  `view/band.tsx`, `workbench/pane.ts`, `view/{workbench,inbox-card,inbox,review,review-plan}.ts*`,
  `plugins/workflow/tsconfig.json`, `items/registry.ts`, their tests

## Open questions

None

## Tasks

- [x] **T1 — The pane draws its tabs and the right place** — tier: standard; files: `pane.tsx`,
  `panes.ts`, `seats.ts`, `types/index.d.ts`, `tests/seats.test.tsx`, `tests/seats-kit.ts`,
  `tests/before-one-pane.test.tsx`, `tests/inbox-focus.test.tsx`.
  Faults 1 to 3 of #89 as the Approach says. Leave `register.tsx` alone, T2 changes it: what has to
  run at `session.start` is hooked in `registerSeatHooks`. Opening a seat afresh clears the kept
  flag. Add the missing tests: an old pane that cannot be closed (`closeOldPanes`; `brokenClose` of
  `tests/engine-kit.ts` is there for it), a place that cannot be kept for the dock and when the old
  one is put back (`goTo`), and the focus ring ignored while Work, Tasks or Review is drawn in the
  dock. Rules: GENERAL-1, GENERAL-2; done when: `some-tests.sh seats one-pane inbox-focus` passes,
  with a test for each of the three faults and each missing path
- [x] **T2 — Every work can be attached by name** — tier: standard; files: `scope/command.ts`,
  `scope/model.ts`, `state.ts`, `local.ts`, `register.tsx`, `tests/attach-command.test.tsx`,
  `tests/scope-kit.ts`, `tests/fixtures.ts`, `README.md`.
  Faults 4 and 6 of #89 as the Approach says. `attachCommand` is told whether the refresh failed, and
  then leaves out `No work is registered`. Rules: GENERAL-1, GENERAL-2, GENERAL-17; done when:
  `some-tests.sh attach` passes with the cases: two repositories of the same folder name and slug, a
  slug equal to another work's branch, a slug equal to the branch of an act, a registry that became
  unreadable after an empty read and after one with items, and a first refresh that failed. Every
  name listed in an answer attaches exactly one work
- [x] **T3 — A watched pull request stands with its work** — tier: standard; files:
  `watch/model.ts`, `watch/watcher.ts`, `view/work-plan.ts`, `inbox/collect.ts`, `scope/pulls.ts`,
  `tests/work-other.test.tsx`, `tests/inbox-scope.test.tsx`, `tests/work-tab-kit.ts`.
  Fault 5 of #89. `PullView` gets `worktree: string`, empty when the target names none. The new
  `scope/pulls.ts` exports `ownerOfPull(pull: Pick<PullView, 'branch' | 'worktree'>): WorkRef | null`,
  used by `watchLines` and by `inbox/collect.ts` in place of `ownerOfBranch`. Leave `scope/model.ts`
  alone, T2 changes it. Rules: GENERAL-1, GENERAL-17; done when: `some-tests.sh work- inbox-scope`
  passes with two open repositories that hold a branch of the same name
- [x] **T4 — A call attaches and reports what it did** — tier: standard; files: `items/actions.ts`,
  `items/handover.ts`, `tests/items-handover.test.tsx`, `tests/items-again.test.tsx`.
  Faults 7 and 8 of #89. After `draft` or `start`, the scope is `auto` when the named work is the one
  this session registered last, else that item. `takeOver` answers
  `{ reply: string; isTaken: boolean }`, and `takeOverNamed` no longer reads the registry again.
  Rules: GENERAL-1, GENERAL-2; done when: `some-tests.sh items-` passes, with `start` and `draft`
  called again on the older of two works, and a store that fails right after the takeover
- [x] **T5 — A saved question is not asked twice** — tier: junior; files: `inbox/asked.ts`,
  `inbox/questions.ts`, `tests/questions-files.test.tsx`.
  Fault 9 of #89. In `rememberAsked` (`inbox/asked.ts`) move the assignment to `here` above the
  `await update(...)`. In `askQuestion` (`inbox/questions.ts`) replace
  `await rememberAsked($, kept)` by
  `await orTell($, 'Which session asked the question could not be kept', rememberAsked($, kept))`,
  with `orTell` imported from `../errors`. Add one test, copying how the file's tests ask a question:
  the write of the state key `asked` is refused (`on('state.set', { plugin: 'workflow', key: 'asked' }
  as object, () => ({ deny: 'asked is locked' }))`); the question is open in Needs you exactly once,
  `ask_user` answers as for any saved question, and a toast names the reason. done when:
  `some-tests.sh questions-` passes
- [x] **T6 — Task titles over two lines are read** — tier: standard; files: `plan.ts`,
  `tasks/files.ts`, `tasks/tick.ts`, `tasks/check.ts`, `items/freeze.ts`,
  `tests/plan-parts.test.ts`, `tests/tasks-tick.test.ts`, `tests/tasks-files.test.ts`,
  `tests/tasks-check.test.ts`, `tests/items-freeze.test.ts`,
  `skills/plan-first/references/plan-format.md`.
  Fault 10 of #89 as the Approach says. A title joins only lines that are indented past its task line,
  not blank and no task line themselves. What follows the closing bold is the rest of the task, with
  its fields. A tick still changes only the `- [ ]` line. Say in the plan format that a title may
  wrap. Rules: GENERAL-1, GENERAL-17; done when: `some-tests.sh plan- tasks- items-freeze` passes: a
  task and a step with a wrapped title are read with their tier, dependencies and files, ticked, and
  frozen but for the tick; a task with a wrapped title added under `## Deviations` is refused; and a
  bold that never closes is named when the plan is written
- [x] **T7 — What was not read, or read long ago, says so** — tier: standard; depends on: T2, T3;
  files: `state.ts`, `forgejo.ts`, `items/stages.ts`, `view/work-branches.ts`, `view/work-plan.ts`,
  `view/work-item.tsx`, `view/band.tsx`, `tests/forgejo.test.tsx`, `tests/items-stages.test.ts`,
  `tests/band.test.tsx`, `tests/work-sure.test.tsx`, `tests/work-left-out.test.tsx`.
  Faults 1 to 4 of #81. `readCi` answers `'unread'` when the call fails. `treeOf` gives the room to the
  live branches of all stacks first, then to merged ones, each in stack order, and keeps the count of
  what was left out. When the last read of the forge failed, a closed pull request on the card and a
  failed CI or a conflict in the band keep standing and end in `, last read`. Rules: GENERAL-1,
  GENERAL-2, GENERAL-6; done when: `some-tests.sh forgejo stages band work-` passes with a test for
  each of the four, the second one with a merged stack of over 60 branches above a live one
- [x] **T8 — The Workbench always has room for its send bar** — tier: senior (how the room is shared
  between four tabs, each drawn by its own code, is found while building); files:
  `workbench/pane.ts`, `view/workbench.tsx`, `view/inbox-card.tsx`, `view/inbox.tsx`,
  `view/review.tsx`, `view/review-plan.ts`, `inbox/pane.ts`, `findings/pane.ts`,
  `tests/workbench.test.tsx`, `tests/workbench-kit.ts`.
  Fault 5 of #81 as the Approach says. The docked tabs and the Reader draw as before. An answer that is
  being typed is never cut, and neither is an approval drawn as if it were whole: a cut one says so.
  Rules: GENERAL-1, GENERAL-16, GENERAL-17; done when: `some-tests.sh workbench review- inbox reader`
  passes, with a test that opens the texts #81 measured (138,297 characters), counts under 100,000
  drawn and finds the send bar, the hints and the line that says where the text is whole
- [x] **T9 — Tidying** — tier: standard; depends on: T7, T8; files:
  `plugins/workflow/tsconfig.json`, `items/registry.ts`, `tests/config-setup.test.tsx`,
  `tests/items-approval.test.tsx`, `tests/items-claims.test.tsx`, `tests/local.test.tsx`,
  `tests/reader.test.tsx`, `tests/scope-kit.ts`, `tests/tasks-tab.test.tsx`,
  `tests/work-limits.test.tsx`, `tests/work-tab-limits.test.tsx`, `tests/workbench-states.test.tsx`,
  `tests/reader-kit.ts`, `tests/workbench-kit.ts`.
  Set `noUnusedLocals` in `tsconfig.json` and remove every name it reports. Move the set-up that
  `tests/reader.test.tsx` and `tests/workbench-states.test.tsx` each repeat into their kits. (`openFrom`,
  which #81 names too, is gone since #85.) Rules: GENERAL-17, GENERAL-20; done when: the checks pass
  and `tsc -p plugins/workflow` reports no unused name
- [ ] **Review** — `workflow:review` passes on the whole change

## Deviations

The first review of this branch changed some of what the tasks above describe.

`readDrawn` takes the placement of the pane before it waits for the state, since Escape closed the pane
in a live look: the engine redraws the pane inline while the close is still waiting.

After a `work` call that registers or takes over work, the scope goes back to `auto` only when `auto`
shows that work over all repositories, judged on a board read anew after the call; otherwise, and when
that read fails, the work itself is attached.

A watched pull request's checkout gives the repository, and the branch of the pull request picks the
work in it that holds that branch; the branch alone is used only when no checkout of the board is named.

A repository whose path ends another's, as `/app` and `/srv/app`, is named by its absolute path
(`/app:csv`) when its shorter forms tell it from no other.

The tidying that the review of this branch found waits for the second branch of the plan.

T8 measures what the Workbench draws rather than the stored texts, since a table draws more characters
than it holds. It also changed `workbench/room.ts` (new), `view/plan-text.tsx`, `view/reader.tsx`,
`README.md` and `tests/workbench-room.test.tsx` (new), and left `view/review.tsx` and
`view/review-plan.ts` as they were. Code that does not fit is left out whole, and very long titles and
kept answers are shortened too, which they say. What is sent is never shortened. The Reader itself can
still overflow for an item whose option details are very long together, as it did before, and so can
the docked Needs you tab. A live look showed that the engine also counts the key of every box, which
tables have many of, and refuses a pane of more than 20,000 nodes; the Workbench keeps to both.

T9 also does the tidying that the review of the first branch put off.
