# One `/work` pane, scoped to the session's work

**Branch:** fix/workflow/one-pane

> Paths are relative to `plugins/workflow/hooks/work/` unless they start with `types/`, `skills/`,
> `plugins/` or `README.md`.

## Goal

`f` opens the full view and Escape goes back to the tab it was pressed on. `/work` becomes one pane
with its tabs inside it, in place of six panes. Each session shows the one piece of work it is
attached to, a plan or an act-first change. Other work stays out of the way, and the full Needs you
view shows nothing but the attached work.

## Why `f` fails today

Checked on Claude Code 2.1.346 with a small test mod in a real terminal, 170 columns wide:

| Pressed in the docked pane | What the engine did |
|---|---|
| open **another** pane id with `placement: "full"` (today's code) | a hidden tab behind the current one, yet it answers `isPlaced: true` |
| open **the same** pane id with `placement: "full"` | the whole window, with the keyboard |
| Escape, opened with `closeOnEscape` | the pane closes completely |
| Escape, and the `ui.close` hook reopens the id docked and does not call `next` | back in the dock, with the keyboard |

The engine does not take the keyboard from a pane the person holds, and a full view needs the
keyboard. `openSeat` trusts `isPlaced`, so nothing is reported. `f` is also drawn only in Needs you
with an item open, while `/work` opens on Work.

## Acceptance criteria

**One pane**
- `/work` opens exactly one pane. Work, Needs you, Tasks and Review are tabs drawn inside it, with
  their counts, and switch by click or by `o`, `i`, `t`, `r`.
- `f` works on every tab, with or without an item: the Reader from Needs you, the Workbench from
  Work, Tasks and Review. `w` opens the Workbench from anywhere. `f` or `w` in the view it opened
  goes back.
- Escape in a full view returns to the tab it was opened from, docked, with the keyboard and the same
  item open. A second Escape gives the keys back to the prompt and leaves the pane open.
- `/work inbox full` and `/work wide` still open the full views.

**Scope**
- A session attaches by itself to the work it drafts, starts or takes over. A resumed session finds
  its work again.
- `/work attach <plan or branch>` and an Attach button attach it to other work; `/work attach none`
  detaches it. The pane always names the attached work.
- Needs you, docked and full, shows, counts and sends only what belongs to the attached work. The full
  view does not mention other work at all.
- Work, Tasks, Review, the Workbench and the band show the attached work. Everything else is one dim,
  folded line on Work, `Other work · 3 · 2 need you`, so nothing that waits is lost.
- An act-first change is a scope exactly as a plan is.
- A question asked while planning belongs to the plan being planned, also after a restart.
- Several sessions can be attached to the same work. Only the one that holds it builds it and answers
  its lead's questions; once that session is gone, Take over on the card moves the work here.
- Without attached work the pane shows what belongs to no work, and offers the list to attach to.

**Out of scope**
- Two sessions building one plan at the same time.
- The lead's queue (#57), and the known panel faults in #81 and #74.

## Approach

**One pane, two facts.** The pane keeps the id `workflow-work`. The state is the `tab`
(`work | inbox | tasks | review`) and the `seat` (`dock | reader | workbench`), which exists already.
`tab` replaces `seatFrom`: the tab under a full view is where Escape goes back to. A value an older
version stored reads as `work`.

**What is drawn follows where the engine put the pane.** At `placement: "full"` the seat is drawn, at
`"dock"` the tab, whatever the stored seat says, since a dialog or Ctrl+C also ends a full view. At
`"inline"`, the only seat outside the fullscreen layout, the stored seat decides.

**Escape.** A full view opens with `closeOnEscape`. The `ui.close` hook, for a close by the person
while a full view is drawn, sets the seat to `dock`, reopens the same id with `focus` and answers
without `next`. If reopening fails, the person is told and the close goes on. When the dock is drawn,
a close is a close.

**Panes left open by the old version.** `/work` closes any pane of the mod other than
`workflow-work`.

**Scope.** `scope` is `{ kind: 'auto' } | { kind: 'item', repo, id } | { kind: 'none' }`, kept per
session, with `id` from `itemId`. `auto` means the newest unmerged work this session registered
(`newestUnmerged`). `draft`, `start` and `take-over` set it back to `auto`. An item that is no longer
registered reads as `auto`.

**Who owns an item of Needs you.** Every `InboxItem` gets `work`, the work it belongs to or null:

| Item | Belongs to |
|---|---|
| plan to approve, consent, handoff | the item it names |
| manual finding, gate row, blocked gate, plan question | the item that holds the checkout |
| reply to approve, notice of finished work | the item that holds the pull request's branch |
| question | the item that holds its worktree, else its `Work:` field |

`ask_user` fills `Work:` with the session's own unmerged work, else the attached one. `collectInbox`
still answers everything, since the gate's dialog looks rows up in it; `scopedInbox` filters it for
whatever is shown, counted or sent. Answers drafted for other work stay drafted.

**Notifications** come for the attached work and for work this session registered. With other work
attached, an approval the lead waits on is therefore still announced.

**Several sessions on one plan.** Any number of sessions may attach to the same work. One of them
builds it, the session that registered it, as today. What the code shares between sessions now:

| Shared | With two sessions building |
|---|---|
| ticks in the plan, the registry of work | safe: a write checks that nobody wrote in between |
| which tasks are started (`tasks/started.ts`, `runs.ts`) | kept in each session's memory, so both start the same task in the same worktree |
| the review gate (`gate/tool.ts`) | calls queue only within a session, so one's decisions can overwrite the other's |
| cleanup (`items/finish.ts`) | does not see the other session's running agents |
| answers from Needs you | go to the lead of the session that sends them, not to the one that asked |

So in a session attached to work another one holds, items whose answer is a message to the lead
(questions, findings, gate rows) are shown without answer buttons, with the line "Answer this in the
session that builds it". A plan approval and a consent are kept in the shared store, and stay
answerable wherever they are today. When the other session is gone, the card has **Take over**, which
asks the lead for `work` `take-over`, with its approval as now. Building from two sessions at once
needs shared records of started tasks, a shared gate lock and answers sent to the right session: that
is its own change, after this one.

**Checks for every task.** `claude plugin test plugins/workflow`, `claude plugin validate
plugins/workflow`, `tsc -p plugins/workflow`, `git diff --check`. While working,
`plugins/workflow/checks/some-tests.sh <word>`. Run from the worktree's root.

**Live look.** Tests mount trees and cannot see where the engine puts a pane, which is how this bug got
through. The lead runs each branch in a real terminal before its gate: `/work`, `f`, Escape, Escape
again, on every tab.

## Rules check

- GENERAL-1: an empty Needs you, no attached work, attached work that ended, a pane narrower than the
  Workbench needs and each placement have a test each.
- GENERAL-2: a view that does not open, or a scope that cannot be kept, is told in a toast, as
  `orTell` does now.
- GENERAL-6: `Tab`, `Seat` and `Scope` are unions.
- GENERAL-16: `seats.ts`, `inbox/collect.ts` and `view/work-plan.ts` are around 200 to 290 lines. The
  scope gets modules of its own (`scope/`).
- GENERAL-17: one `scopedInbox` and one `scopedCheckouts`, used by every view.
- GENERAL-18 (manual): every criterion above has a test that fails without the change.
- GENERAL-21 (manual): `questions.md` gets a `Work:` field. You settled this for new fields on
  2026-12-13 (Q2): extend the file and keep reading old ones. A question without the field reads as
  before and belongs to its worktree's work, or to none. `seatFrom` lives only in the session.

## Stacks

- **Stack 1**: base `master`
  1. `fix/workflow/one-pane`: T1
  2. `feat/workflow/session-scope`: T2
  3. `feat/workflow/attach`: T3

## Files to touch

- T1: `types/index.d.ts`, `panes.ts`, `seats.ts`, `pane-titles.ts`, `register.tsx`, new `pane.ts` and
  `view/tab-bar.tsx`, `inbox/{focus,pane,notify}.ts`, `inbox/register.tsx`, `findings/pane.ts`,
  `items/pane.ts`, `tasks/pane.ts`, `workbench/pane.ts`,
  `view/{inbox,reader,workbench,work,tasks,review}.tsx`, their tests, `README.md`
- T2: new `scope/model.ts` and `scope/state.ts`, `types/index.d.ts`,
  `inbox/{collect,store,questions,pane,notify,focus}.ts`, `view/inbox-card.tsx`, `pane-titles.ts`, `findings/pane.ts`,
  `items/actions.ts`, `view/band.tsx`, their tests
- T3: `register.tsx`, `pane.ts`, `items/pane.ts`, `tasks/pane.ts`, `findings/pane.ts`,
  `workbench/pane.ts`, `lead-message.ts`, `view/{work-plan,tasks-plan}.ts`,
  `view/{tab-bar,work,work-item,tasks,workbench}.tsx`, their tests, `README.md`

## Open questions

- **When a session attaches to a plan that another session started, what should attaching do?** (you,
  Q11) Answered: two sessions on one plan are fine as far as sharing its state causes no trouble. It
  does for building (see "Several sessions on one plan"), so any session may attach and follow, one
  builds at a time, and Take over moves the building once that session is gone.

## Tasks

- [x] **T1 — One pane with tabs inside, and full views that open and go back** — tier: senior
  (cross-cutting: every tab, the focus ring and the engine's pane rules meet here); files: those of
  T1 above.
  Replace the six pane ids by one. Register one `ui.render` hook for it in `pane.ts`, which draws the
  tab bar with the tab, or the full view, as the Approach says. Turn `NeedsYouPane` into the view that
  draws Needs you (`inbox | reader | workbench`), since the pane id no longer tells them apart. Move
  the counts from the pane titles into the tab bar. Make `f` and `w` work on every tab and without an
  item. Rewrite the `ui.close` hook for Escape. The fake engine of the tests must refuse a full view
  for a pane id other than the one that has the keyboard, as the real one does, so that the old code
  fails. Rules: GENERAL-1, GENERAL-2, GENERAL-6, GENERAL-17, GENERAL-20; done when: the checks pass,
  a test presses `f` on each tab and Escape from each full view, and the README describes the keys.
- [x] **T2 — The session's scope, and Needs you by scope** — depends on: T1; done when: the checks
  pass, and with two registered plans that both have items waiting, Needs you shows, counts, notifies
  and sends only those of the attached one
  - [x] **T2.1 — The scope: its type, what it resolves to, and which work owns a checkout, a branch or
    a question** — tier: standard; files: `scope/model.ts`, `scope/state.ts`, `types/index.d.ts`,
    `tests/scope.test.ts`; adds: `type Scope`, `type WorkRef = { repo: string; id: string }`,
    `readScope($): Promise<Scope>`, `attach($, scope: Scope): Promise<void>`,
    `attached(scope: Scope): BoardItem | null`, `ownerOfCheckout(path: string): WorkRef | null`,
    `ownerOfBranch(name: string): WorkRef | null`, `isSameWork(a: WorkRef | null, b: WorkRef | null): boolean`,
    `scopedCheckouts(scope: Scope): Checkout[]`; done when: `some-tests.sh scope` passes with the
    cases auto, attached, ended item, none, and two repositories that hold the same slug
  - [x] **T2.2 — The `Work:` field of a question** — tier: standard; depends on: T2.1; files:
    `inbox/store.ts`, `inbox/questions.ts`, `tests/questions-files.test.tsx`,
    `tests/questions-format.test.tsx`; done when: `some-tests.sh questions` passes, a question reads
    back with its work after a restart, and a file without the field reads as before
  - [x] **T2.3 — Owners in the inbox, and every shown, counted, notified and sent list filtered** —
    tier: standard; depends on: T2.2; files: `inbox/collect.ts`, `inbox/pane.ts`, `inbox/notify.ts`,
    `inbox/focus.ts`, `view/inbox-card.tsx`, `pane-titles.ts`, `findings/pane.ts`, `view/band.tsx`, `items/actions.ts`, their
    tests; done when: the tests for `inbox`, `band`, `gate` and `items` pass, Send and Let the agent
    decide leave the drafts and items of other work alone, and `draft`, `start` and `take-over` set the
    scope to auto, and a question, finding or gate row of work another session holds cannot be answered
- [x] **T3 — Attach, and the tabs by scope** — depends on: T2; done when: the checks pass, and a
  session with three registered items shows one of them and a single folded line for the rest
  - [x] **T3.1 — Work: the attached item, and Other work as one folded line with its list to attach
    to** — tier: standard; files: `view/work-plan.ts`, `view/work.tsx`, `view/work-item.tsx`,
    `items/pane.ts`, `tests/work-*.test.tsx`, `tests/work-tab-kit.ts`; done when: `some-tests.sh work-`
    passes, also with no attached work, when the list is open by itself
  - [x] **T3.2 — Tasks and Review by scope** — tier: standard; files: `view/tasks-plan.ts`,
    `view/tasks.tsx`, `tasks/pane.ts`, `findings/pane.ts`, `tests/tasks-tab.test.tsx`,
    `tests/review-tab.test.tsx`; done when: `some-tests.sh tasks-tab review-` passes
  - [x] **T3.3 — `/work attach`, the name of the attached work in the tab bar and the full views, and
    Take over on work whose session is gone** — tier: standard; depends on: T3.1, T3.2; files:
    `register.tsx`, `pane.ts`, `lead-message.ts`, `view/work-item.tsx`, `view/tab-bar.tsx`, `view/workbench.tsx`,
    `workbench/pane.ts`, `tests/tabs.test.tsx`, `tests/workbench*.test.tsx`, `README.md`; done when:
    the checks pass; `/work attach` with an unknown or ambiguous name lists what can be attached
- [ ] **Review** — `workflow:review` passes on the whole change

## Deviations

- **T1 also keeps all the text typed in an answer visible** (asked by the person, 2026-12-14). Measured in
  a real terminal: in the Reader and in the boxed pane of a narrow terminal the field stays one row tall
  and cuts the text; docked at the side it grows to a third of the pane only. The field gets a width and
  a height that follows the text. Extra file: `view/inbox-card.tsx`, in a commit of its own.
- **T2: a question the session asked itself is never held**, also when another session holds the work it
  belongs to: its answer goes to the lead that asked. Which questions those are is kept in the session's
  own state. A pending reply or fix of the watch is not held either, since only the session that watches
  has it. New files: `scope/inbox.ts` and `inbox/asked.ts`.
- **T2: a question about taking over work another session holds shows whatever work is attached**, since
  the person must be able to answer it.
- **T2: every item counts as seen once it waits**, so attaching to other work announces nothing that was
  already there.
- **T2 alone hides items that belong to no work while work is attached.** T3's "Other work" line counts
  them too, so the two are merged together.
- **T2: the order in which a question this session asked gets its work**: the work that holds its worktree
  when that is this session's own, else the registered work its `Work:` line names, else this session's
  newest unmerged work, else none. A question of another session about work in a repository that is not
  open here cannot be answered here.
- **T2: a pending reply or fix of the session's own watch is always announced**, whatever work its branch
  belongs to.
- **T2: the `Work:` line is the last one of a question**, since an older plugin reads a line it does not
  know as part of the field above it. The file gets no version and no migration.
- **T2: a failed read of the registry keeps the items last read.** While it was never read, what goes to a
  lead cannot be answered, since nobody can tell whose it is.
- **T2.1, T3.1 and T3.3 are ticked by hand**: `task_done` and `run_tasks` do not read a task whose title
  wraps over two lines.
- **T3: without attached work, the checkouts, agents and watched pull requests no work holds are drawn
  directly**, and the other registered work stands open under them. With work attached they all sit in
  the folded line.
- **T3: the card of the attached work is always open**, so the folding of cards is gone, with the tests
  that covered it.
- **T3: a session once found gone stays gone** until the mod restarts; the sessions that still run are
  asked again at each refresh of the board. New file: `items/gone.ts`.
- **T3: `/work attach none` says so and opens nothing**; attaching to a name opens the Work tab.
- **T3 also recounts what waits in Needs you when the attached work changes.** A live run showed the count
  of the work before until the next refresh.
- **The tidying the reviews of T1 and T2 deferred is done on T3's branch**, before its first review.
- **T3: Take over and Clean up are offered only for work in the repository the session is in**, the one the
  `work` tool acts on, so that neither can ask about other work of the same name.
- **T3: the test of two plans whose branch keys join the same way is replaced**, since only one card is
  drawn now. The new test covers the keys of the `Other work` rows.
