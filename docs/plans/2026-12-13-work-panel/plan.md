# The /work panel: cards, drawn Markdown and a full seat

**Branch:** feat/workflow/60-question-format
**Issue:** #60

> Paths are relative to `plugins/workflow/hooks/work/` unless they start with `types/`,
> `skills/` or `plugins/`.
> The approved design is the canvas "rustsmith /work panel redesign". Its boards are saved in the
> base checkout under `.tasks/drafts/panel-design/canvas/` (`After-*.dc.html`, `Flow.dc.html`,
> `Spec.dc.html`, `Band.dc.html`), and `.tasks/drafts/panel-design/ui-gallery.tsx` shows each engine
> element in use. Where this plan and a board differ, this plan wins.

## Goal

`/work` becomes easy to read and quick to answer. Every item in Needs you is a card with its
Markdown drawn, the recommended answer stands out, and a plan or a pile of questions can be read in
a full-screen seat. The Work, Tasks and Review tabs and the band get the same look. What the person
approves stays exactly the stored text.

## Acceptance criteria

**From #60**
- A question with a list, a table and a code block reads as such in Needs you, also after the
  session restarted and read it back from its file.
- The workflow plugin works without prismantis: no dependency is added, and every text is then
  drawn by the engine's own `Markdown` element.
- The text a person approves is the stored text. The drawn view hides nothing: HTML comments, link
  targets and invisible characters are visible, and the source is one press away.

**From the design**
- Needs you, docked: bordered cards with a coloured kind chip, the place (`file:line`), a drawn
  body, the finding's code, hotkeys 1-9 on the focused card only, the recommended answer as the
  primary button, answered items folded to one line, and a send bar with progress.
- Reader (full seat): the list of items beside the one open item; for a plan Rendered | Source, the
  digest and line count, and an outline to jump by. `f` or Read opens it, Escape goes back to the
  same item.
- Workbench (full seat): work items, tasks with review, and Needs you side by side. `w` or
  `/work wide` opens it.
- Focus, unfolded items, the Source choice and drafts are the same in every seat and survive a reload.
- Work: each item with its stage line, progress, branch tree and agents. Tasks: six marks that
  differ, finished branches folded, waves. Review: verdict card, findings as cards with code, passed
  rules folded. Band: the newest item's stage, its progress, and what waits on the person.
- `ask_user` takes options with a label, a detail and one recommendation, and a kind of answer:
  choice, multi, confirm or text. Plain string options still work.

**Out of scope**
- The lead's queue ("Next up for the lead", and "next: …" in the band): #57.
- A toast with a "Read it" button: the engine's toasts hold no button. The toast names
  `/work inbox full` instead.

## Approach

**Pure drawing, prepared texts.** Views stay synchronous functions of data. Drawing Markdown is
async, so the `ui.render` hook prepares the texts it needs first and hands the view a `Map` from text
id to drawn element. Only open items are prepared, which also keeps a drawing under the engine's
100,000 characters. State and decisions stay out of `view/`, so the backend can move later.

**prismantis is optional.** `view/markdown.ts` calls `$.prismantis.markdown(...)` directly inside a
guarded async function. Checked on this build: without prismantis the call throws a `TypeError` that
a `.catch` takes, and `claude plugin validate` accepts it. Any failure, or `undefined`, falls back to
`<Markdown>`. The noun is declared in `types/index.d.ts` as the small shape we call; nothing goes into
`dependencies`.

**Nothing hidden.** Two kinds of text:
- *Read* texts (questions, findings, hand-off summaries) pass through `revealed` from
  `view/plan-text.tsx`, then are drawn whole.
- *Exact* texts (plan approvals, held reply and fix drafts, consents) are cut into blocks first.
  Fenced code is drawn by `Code`, with its info string as a dim line above. Prose whose constructs are
  all known to be drawn in full is given to Markdown, with every inline link's target written out
  as `⟨target⟩`. Any other block (raw HTML or a comment, entities, reference or footnote
  definitions, images, math, `{role:…}` markup, a table row with more cells than its header) is
  drawn as its own source. Allowing what is known instead of listing what is dangerous means a
  construct nobody thought of shows as source, never disappears.

**Focus and hotkeys.** A hotkey works on any button of the focused pane, and of two with the same
key the later drawn wins. So only the focused item's card gets `1`-`9`, `a`, `c`, `n` and `v`. Focus
is the item's key in `$.state`, set by a `ui.focus` hook that reads the item from the element's key,
and by `j`/`k`, which call `$.ui.focus`. Enter presses the focused button; the engine takes no Enter
hotkey, so Send also has `0`.

**Seats.** The four docked panes stay. The Reader and the Workbench are panes of their own
(`workflow-reader`, `workflow-workbench`), opened with `placement: 'full', closeOnEscape: true` only
from the person's command or press. A `ui.close` hook with origin `person` focuses the docked pane
they came from. When the engine does not place the pane, the person is told why and the docked pane
stays; when it gives the pane another seat, that pane draws the docked cards. A plan longer than one
screen offers Read; nothing opens by itself.

**One scroller to a pane.** The engine allows one scrolling box with nothing beside it. So in the
Reader the list and the open item share it, and the list is kept in view with
`marginTop = scroll.offset`, which the engine redraws on each scroll. The Workbench scrolls as one.

**Buttons never run work.** Run again, Open gate and Clean up send the lead a fixed message in the
person's name, as Send does. An agent's option is only ever recorded as an answer. The mod's own
buttons (Approve, Send, Let the agent decide, Discard) are drawn apart from an agent's options.

**A recommendation has a source.** The primary look goes to the option the agent marked, or to the
answer the person gave the same rule before (`findings/similar.ts`). The mod invents none.

**Finding code.** `report_findings` takes an optional `fix`, a unified-diff hunk, kept in
`review.json`. A card shows it as a diff; without one it shows the lines around `file:line`, read from
the worktree when the card opens. The read stays inside the worktree.

**Live look.** Tests mount trees, they do not show a terminal. Each pull request lists what to look at
with `claude --plugin-dir <worktree>/plugins/workflow`, at about 48 and 130 columns, with and without
prismantis. The person looks before merging.

**Size.** Each branch is planned at about 300 to 900 code lines, tests and Markdown not counted.
T1 to T6 run mostly in order. T9 and T10 need only T3, and within T2 up to three steps run side by side.

**Checks for every task.** `claude plugin test plugins/workflow` (1512 pass today),
`claude plugin validate plugins/workflow`, `tsc -p plugins/workflow`, `git diff --check`. A test that
pins the old look changes with the look; what it checks about behaviour stays.

## Rules check

- `GENERAL-1` — empty context, no options, zero items, a file shorter than the line, a pane narrower
  than 30 columns and a missing review each have a drawn state and a test.
- `GENERAL-2` — a failed prismantis call falls back on purpose, said in the function's doc; a file
  that cannot be read shows its reason on the card.
- `GENERAL-6` — `AnswerKind`, `Seat`, `BlockKind` and the chip kinds are unions, not booleans.
- `GENERAL-7` — T6 takes a path from a review: it is collapsed, must resolve inside the worktree,
  and is refused otherwise. Agent text reaches the screen only through `revealed`, `safeLine` or the
  exact blocks.
- `GENERAL-11` — no dependency is added.
- `GENERAL-13` to `GENERAL-17` — as in the files around; `inbox/collect.ts` (313 lines) loses its
  wording to `inbox/cards.ts` instead of growing.
- `GENERAL-18` — every task ships tests that fail without it.
- `GENERAL-21` — `questions.md` gets new fields and old files are still read, as the person decided (Q2). Stored questions and drafts with
  string options and no kind still read. `review.json` gains an optional field older readers ignore, so
  its version stays 2.

## Stacks

- **Stack 1**: base `master`
  1. `feat/workflow/60-question-format`: T1
  2. `feat/workflow/60-drawing-kit`: T2
  3. `feat/workflow/60-needs-you-cards`: T3
  4. `feat/workflow/60-reader`: T4, T5
  5. `feat/workflow/60-review-cards`: T6, T7
  6. `feat/workflow/60-work-and-tasks`: T8, T9, T10
  7. `feat/workflow/60-workbench`: T11, T12

## Files to touch

- `types/index.d.ts`
- `inbox/{questions,options,store,answers,collect,cards,expanded,focus,register,notify,yolo}.ts(x)`
- `view/{markdown,exact-text,card,inbox,plan-text,reader,workbench,review,work,items,tasks,task-row,band,shared}.ts(x)`
- `findings/{model,excerpt}.ts`, `tasks/waves.ts`, `seats.ts`, `register.tsx`
- `tests/*` for each of the above
- `skills/orchestrate/SKILL.md`, `plugins/rules/agents/reviewer.md`,
  `plugins/rust-core/agents/reviewer.md`, `README.md`

## Open questions

- **Does this plan also build a first "Next up for the lead"?** (the person, Q1) Answered: no. Waves
  now; Next up and the band's next step come with #57.
- **May `questions.md` get new fields, read in the old and the new form?** (the person, Q2) Answered:
  yes, extend `questions.md` and keep reading old files.

## Tasks

- [x] **T1 — Questions keep their Markdown and their options' details** (GENERAL-1, GENERAL-6, GENERAL-21) — tier: standard;
  files: `types/index.d.ts`, `inbox/options.ts`, `inbox/questions.ts`, `inbox/store.ts`,
  `inbox/answers.ts`, `inbox/collect.ts`, `inbox/yolo.ts`, `inbox/register.tsx`, `view/inbox.tsx`,
  `tests/questions-*.test.tsx`, `tests/inbox*.test.tsx`, `skills/orchestrate/SKILL.md`;
  done when: the checks pass and a question with a table, a nested list and a fenced block reads back
  from its file character for character.
  One chain, so one implementer.
  - Types: `AnswerKind = 'choice' | 'multi' | 'confirm' | 'text'`;
    `Option = { label: string; detail: string; isRecommended: boolean }`;
    `Question.options: Option[]`, `Question.answer: AnswerKind`; `Draft.picks?: string[]` for multi.
  - `inbox/options.ts`: `readOptions(raw: unknown): Option[]` takes strings and
    `{ label, detail?, recommended? }`, keeps four, makes a label one line of at most 60 characters
    (longer ones are cut with `…` and the whole label becomes the start of the detail), and keeps only the first
    recommendation. `readAnswerKind(raw, options)`: an unknown or missing kind is `choice` with
    options and `text` without; `confirm` without options gets Yes and No.
  - `ASK_SCHEMA`: `options` items are a string or an object; `answer` is the enum; `context` says it
    is Markdown. `readQuestions` runs stored questions through the same readers.
  - `questions.md`: a line break in the context is written as `\n` after escaping, which no escaped
    text can contain, since a backslash is written `\\`. New lines `Details:` (one per option, same
    separator, empty ones kept), `Recommended: <number>` and `Answer: <kind>`, each left out when it
    says nothing. Files without them read as before.
  - Multi: pressing toggles the label in `picks`, and the answer is the labels joined with `, `. The
    answer sent to the lead is always the labels and the note, in today's message format.
  - The tab keeps today's look in this task; it only draws labels from the new type.
- [x] **T2 — The drawing kit: Markdown, exact text, cards, focus** (GENERAL-1, GENERAL-2, GENERAL-7) — depends on: T1;
  done when: the checks pass and each step's tests do
  - [x] **T2.1 — `view/markdown.ts`: prismantis or the engine** — tier: standard; files:
    `view/markdown.ts`, `types/index.d.ts`, `tests/view-markdown.test.tsx`; adds:
    `prepareTexts($, { surface, elements }, texts: readonly { id: string; text: string; columns: number }[]): Promise<ReadonlyMap<string, RenderElement>>`;
    tests: no prismantis → a `Markdown` element with the revealed text; prismantis answers
    `undefined` or throws → the same; prismantis answers a tree → that tree; `U+202E` → `⟨U+202E⟩`;
    done when: the tests pass and `claude plugin validate plugins/workflow` lists no new dependency
  - [x] **T2.2 — `view/exact-text.tsx`: a drawing that hides nothing** — tier: senior (the set of
    constructs known to be drawn in full is found while writing it, and a miss would hide text from an
    approval); files: `view/exact-text.tsx`, `tests/view-exact-text.test.tsx`; adds:
    `BlockKind = 'prose' | 'fence' | 'source'` and
    `exactBlocks(text: string): { kind: BlockKind; text: string; info: string }[]`, whose blocks
    joined give the whole text; tests: a comment, an entity such as `&zwnj;`, a reference
    definition, an image, a footnote, `{dim:x}`, an uneven table row, a fence with an info string,
    an unclosed fence, `\r\n`, an empty text; `[a](b)` → `a` and `⟨b⟩` both drawn; the plan in
    `docs/plans/2026-12-12-work-items/plan.md` is mostly prose and fences; done when: the tests pass
  - [x] **T2.3 — `view/card.tsx`: card, chip, choices, bars, links** — tier: standard; files:
    `view/card.tsx`, `tests/view-card.test.tsx`; adds: `card`, `chip`, `sectionRule`,
    `choiceButtons(elements, { id, options, picked, isFocused }, press)` (digits only when focused,
    the recommended one primary until another is picked, details listed below), `progressBar` (the
    `Progress` element), `splitBar` (`━` in ok, error and warning), `codeBlock` (`Code`, as a diff or
    with a gutter), `fileLink` and `pullLink` (`Link`; plain text without a path or URL); done when:
    the tests pass at 48 and 24 columns
  - [x] **T2.4 — `inbox/focus.ts`: which item has focus** — tier: standard; depends on: T2.1; files:
    `inbox/focus.ts`, `inbox/expanded.ts`, `tests/inbox-focus.test.tsx`; adds: atoms `focus: string | null`
    and `source: string[]` (items shown as source), `readFocus`, `focusOn`, `toggleSource`,
    `itemOfElement(element, ids)`, and `registerFocusHooks(on)` for the Needs you pane; a focus on an
    item that is gone falls to the first one left; the two keys are declared in `types/index.d.ts` by
    T2.1; done when: the tests pass
- [x] **T3 — Needs you as cards** (GENERAL-16, GENERAL-18) — tier: senior (it ties the kit, focus, drafts and ten kinds of item together); depends on: T2;
  files: `inbox/cards.ts`, `inbox/collect.ts`, `inbox/register.tsx`, `inbox/notify.ts`, `view/inbox.tsx`,
  `view/shared.tsx`, `register.tsx`, `tests/inbox*.test.tsx`, `tests/tabs.test.tsx`;
  done when: the checks pass and a mounted tab of every `InboxKind` matches
  `After-NeedsYou.dc.html` in order, chips, hotkeys and folding.
  - `InboxItem` gets `options: Option[]` in place of `shorthands`, `body` (Markdown) beside a one-line
    `meta`, `isExact`, and `place: { worktree, file, line } | null`; the wording per kind moves to
    `inbox/cards.ts`. The answers sent and recorded keep today's words, since `decisions.json`, the
    gate and `items/review.ts` read them.
  - The focused card is open: body, options, note field, recommendation line. Other items are a
    title and one dim line; an answered one is `✓ title  answer`. With no focus yet, the first
    unanswered item is open.
  - The plan card says tasks, lines and "exact text kept", with Read (until T5 it unfolds the text as today) and Approve `a`.
  - Keys: `j`/`k` move, `1`-`9` choose, `n` note, `0` send. The hint line shows them while the pane has
    focus.
  - Titles of open panes carry the counts (`Needs you 5`, `Review 3`): retitled only when a count
    changed, and only for panes `$.ui.panes()` lists, so a closed pane stays closed.
- [x] **T4 — Seats: docked and full** (GENERAL-1, GENERAL-6) — tier: standard; depends on: T3;
  files: `seats.ts`, `register.tsx`, `types/index.d.ts`, `tests/seats.test.tsx`; done when: the
  checks pass and the tests cover each way in and out in the table of `Flow.dc.html` that concerns the Reader, a pane that was
  not placed, and a close that was not the person's.
  Adds `Seat = 'dock' | 'reader'` (T11 adds `'workbench'`), the atom `seat`, `openSeat($, seat, from)`,
  `registerSeatHooks(on)` and the command `/work inbox full`. `/work` alone opens the last seat of
  the session. Until T5 the Reader draws the docked cards.
- [x] **T5 — The Reader** (GENERAL-1, GENERAL-7, GENERAL-18) — tier: senior (exact text, parts, outline and scrolling meet here); depends on: T4;
  files: `view/reader.tsx`, `view/plan-text.tsx`, `inbox/register.tsx`, `inbox/notify.ts`,
  `tests/reader.test.tsx`, `tests/plan-*.test.tsx`; done when: the checks pass, the mounted Reader
  matches `After-NeedsYou-Full.dc.html`, and a test joins every Source part of a plan and gets the
  stored text.
  - The list keeps its place while the item scrolls; under 100 columns it gives way to a line
    `◂ 3 of 5 ▸`.
  - A plan is drawn one `##` section at a time through `exactBlocks`, each in a box with its own key.
    Parts hold whole sections up to 20,000 characters; a longer section is cut as `partsOf` cuts now.
    The outline lists the `##` headings outside fences and jumps with `$.ui.scroll` to the key, turning
    the part first.
  - Above the text: "stored text · sha … · N lines · approved = stored", and how many hidden characters
    are shown as marks, with the first line. `v` switches Rendered | Source.
  - Approve, Ask for changes and the note are the docked drafts; Send is still what sends them.
  - `f` and Read open it on the focused item. A new item's toast ends with `/work inbox full`.
- [x] **T6 — A finding carries its code** (GENERAL-7, GENERAL-21) — tier: standard; depends on: T3;
  files: `findings/model.ts`, `findings/excerpt.ts`, `records.ts`, `inbox/collect.ts`,
  `inbox/register.tsx`, `plugins/rules/agents/reviewer.md`, `plugins/rust-core/agents/reviewer.md`,
  `tests/findings*.test.tsx`, `tests/excerpt.test.ts`; done when: the checks pass.
  - `ReviewResult.fix: string` (empty without one), from an optional `fix` in `REPORT_SCHEMA`,
    described as one unified-diff hunk of at most 20 lines; a longer one is left out and the reply says
    so. A gate row finds its fix through `sameFinding`.
  - `excerptOf($, worktree, file, line): Promise<Excerpt>` with
    `Excerpt = { kind: 'lines'; start: number; text: string } | { kind: 'none'; reason: string }`:
    three lines each side, at most 1 MB read. Refused: an absolute path, one that leaves the
    worktree, and a link that leads out of it. A stale review says that the lines may have moved.
- [x] **T7 — Review as cards** (GENERAL-1, GENERAL-18) — tier: standard; depends on: T6;
  files: `view/review.tsx`, `view/shared.tsx`, `lead-message.ts`, `register.tsx`,
  `tests/review-tab.test.tsx`, `tests/tabs.test.tsx`; done when: the checks pass and the mounted tab
  matches `After-Review.dc.html`.
  A verdict card per reviewed branch (chips for review, gate and stale; split bar; counts; scope and
  age), findings as cards with the first open, gate rows that wait linking to their card in Needs you,
  passed rules folded to a count, branches without a review on one line. `lead-message.ts` adds
  `tellLead($, message: LeadMessage)` with
  `LeadMessage = { kind: 'run-review' | 'open-gate' | 'clean-up'; … }`, the fixed texts, and names
  passed through `safeLine`.
- [x] **T8 — The Work tab** (GENERAL-1, GENERAL-18) — tier: standard; depends on: T7;
  files: `view/work.tsx`, `view/items.tsx`, `tests/items-board.test.tsx`, `tests/work-tab.test.tsx`;
  done when: the checks pass and the mounted tab matches `After-Work.dc.html` without its "Next up"
  card.
  A card per item of this session, the newest with unmerged work open: name with its first issue,
  stage chip, stage line, progress, branches as a tree in which neighbours that are merged, or green
  with nothing open, fold to one line, agents, and "N need you ›" which opens Needs you. Other
  items are one line. A merged item whose worktrees are still there has Clean up. Other sessions and
  other checkouts follow, dim; the forge and the watch are the last line.
- [x] **T9 — The Tasks tab** (GENERAL-1, GENERAL-18) — depends on: T3; done when: the checks pass and the mounted tab matches `After-Tasks.dc.html`
  - [x] **T9.1 — `wavesOf` in `tasks/waves.ts`** — tier: junior; files: `tasks/waves.ts`,
    `tests/waves-of.test.ts`; copy: `waitsFor` in the same file; adds:
    `wavesOf(tasks: readonly PlanTask[]): string[][]`, which puts each top-level task whose ID matches
    `UNIT_ID` one wave after the latest task it or its steps wait for, its own steps not counted, and
    tasks in a circle together in a last wave; tests: `[]` → `[]`; T1, T2 after T1, T3 → `[[T1, T3], [T2]]`;
    T2.1 after T1 → `[[T1], [T2]]`; T1 after T2 and T2 after T1 → `[[T1, T2]]`; a dependency on an
    unknown ID is ignored; done when: `claude plugin test plugins/workflow` passes
  - [x] **T9.2 — Marks, folding, waves** — tier: standard; depends on: T9.1; files:
    `view/tasks.tsx`, `view/task-row.tsx`, `tests/tasks-tab.test.tsx`; the marks are `○ ● ◑ ◎ ↻ ✓` with
    fixing in the error colour, the status word stands at the right, branches whose tasks are all
    complete fold, a fixing row names the open gate rows in its files, and the Waves and Review
    sections follow; done when: the checks pass
- [x] **T10 — The band** (GENERAL-1, GENERAL-18) — tier: standard; depends on: T3;
  files: `view/band.tsx`, `register.tsx`, `tests/band.test.tsx`, `tests/tabs.test.tsx`; done when: the
  checks pass and the band matches `Band.dc.html` without "next: …".
  One row for the newest unmerged item: issue or name, stage, tasks, agents, `◆ N need you`. What is red
  comes before counts (failed CI, conflict, a forge that cannot be read, watch problems), and a stack
  that was handed over says it is ready for you. Parts drop from the end until the row fits; what
  needs the person and what is red go last. Without an item it keeps today's facts.
- [x] **T11 — The Workbench** (GENERAL-1, GENERAL-18) — tier: standard; depends on: T5, T7, T8, T9, T10;
  files: `view/workbench.tsx`, `seats.ts`, `register.tsx`, `tests/workbench.test.tsx`; done when: the
  checks pass and the mounted pane matches `After-Workbench.dc.html` without "Next up".
  Three columns made of the tabs' own functions at their column's width, nothing drawn twice in code;
  from 100 to 129 columns two, and under 100 it says it needs more room and offers the dock. `w` and
  `/work wide` open it, `f` goes to the Reader, Escape back. `Seat` gets `'workbench'`.
- [x] **T12 — README says how the panel works now** — tier: junior; depends on: T11;
  files: `README.md`; copy: the section "The `/work` sidebar"; done when: that section names the
  seats (`f`, `w`, `/work inbox full`, `/work wide`), the keys `j k 1-9 n a c v 0`, that prismantis is
  used when installed and not needed, the marks `○ ● ◑ ◎ ↻ ✓` with their meaning, and the three buttons
  that message the lead; and `git diff --check` passes
- [ ] **Review** — `workflow:review` passes on the whole change

## Deviations

- T1, branch `feat/workflow/60-question-format`: the plan has today's tab draw only the labels. The
  review found that a cut label could then not be read in full before T3, so the tab also lists each
  option's detail and names the recommended one, as plain text under the question. T3 replaces it.
- T1: the labels of one question are kept distinct, an exact repeat is dropped, and line breaks other
  than `\n` are written as `\r`, `\l` and `\p` in `questions.md`.
- T1: `text()` moved from `inbox/questions.ts` to `inbox/options.ts`, so `gate/tool.ts`,
  `items/tool.ts`, `tasks/target.ts` and `tasks/tool.ts` changed their import.
- T2.1, branch `feat/workflow/60-drawing-kit`: `$.prismantis` is declared in `view/markdown.ts`, not
  in `types/index.d.ts`. In the contract it claims that this plugin provides the noun, and
  `claude plugin validate` warns about it.
- T2.1 and T2.2, decided by the person on 2026-12-13: the Markdown is never modified. Every text, also
  one that is approved, goes as stored to prismantis, or to the engine when prismantis is missing
  (`prepareTexts` in `view/markdown.ts`). It is not revealed, escaped, annotated or cut into blocks, so
  `view/exact-text.tsx`, `BlockKind` and `exactBlocks` are gone, and T3 and T5 use `prepareTexts`. This
  replaces "Nothing hidden" in the Approach, the mark count of hidden characters in T5, and the
  "hides nothing" half of the criterion from #60. Every full seat has a Source view of the stored text,
  for any item: the Reader in T5, the Workbench in T11. Invisible characters are seen there, named by
  `revealed`, and only there.
- T2.1: the engine refuses a whole pane over one control character, which prismantis drops itself. Only
  when the engine draws, those characters are left out too.
- T2.2: a path, glob, command or identifier in a text for the person goes in backticks, since `*.log`
  in plain text is read as Markdown. The description of `ask_user` and the plan format say so.
- T2.3: `choiceButtons` also takes `columns`, and lists an option under the buttons when its button is
  wider than that, so a long label can be read in full. `fileLink` links absolute paths only, so the
  caller resolves a relative one against its worktree first.
- T2.4: `elementIds` in `view/inbox.tsx` is exported for the focus hook. `itemOfElement` knows the
  key of every element today's tab draws for an item; T3 adds those its cards bring, such as `choice`.
- T3, branch `feat/workflow/60-needs-you-cards`: the plan card shows its tasks, its lines and "exact text
  kept"; the stacks and the list of tasks show once Read unfolds the text. It has its own chip,
  `PLAN APPROVAL`, and the title "Approve this plan: …", since the person once overlooked an approval.
  The message to the lead still says "Plan ready: …".
- T3: an open card shows the whole context of a question, so More… and Less are gone for questions.
  Worktree paths in a context are no longer shortened, since the Markdown is not modified.
- T3: `j`, `k` and `n` are small buttons in the hint line, since a hotkey works only on a button.
- T3: the progress in the send bar leaves notifications out, since they take no answer. `Review 3` counts
  the failed findings of every checkout; the manual ones are counted in Needs you.
- T3: the answer given before to the same rule is the recommended first option, with its source as the
  option's detail.
- T3: the render hook of the tab is in `inbox/pane.ts`, the card in `view/inbox-card.tsx`, the pane ids in
  `panes.ts` and the counted titles in `pane-titles.ts`. `inbox/notify.ts` needed no change.
- T3: the texts the mod writes itself (hand-off summary, give-up and take-over questions) are written as
  Markdown lists, with branches and paths in backticks, since plain lines are joined into one paragraph.
  A give-up or take-over question that waits during the update is asked again.
- T5 also takes this from T3: a text over 20,000 characters is cut after a line break, which can fall
  inside a fenced block and then draws the rest of it as prose. Cut it where no block is open.
- T3 was started by hand instead of with `run_tasks`, which still held an earlier agent as running (#73).
- T4, branch `feat/workflow/60-reader`: the state also keeps `seatFrom`, the docked tab a full seat goes
  back to. After any close of the Reader the seat is the dock again; only the person's own close also
  takes the keyboard back to that tab. A Reader the engine does not place is closed, since the engine
  keeps such a pane and would draw it later.
- T5: "approved = stored" shows only while the digest of the shown text is the one an approval is kept
  under; otherwise the line and the note above the text say so.
- T5: each part of a plan is drawn in a box from every `##` heading on, so that the outline can go there.
  A link whose definition stands under another heading is therefore not resolved. The outline lists at
  most 40 headings.
- T5: when the Reader does not open, a toast says why and the text of a plan unfolds in its docked card.
- T5: "Give the plan up" on the board is left out, since no docked action exists for it. `v` and the two
  views are in the full seat only.
- T5, after the review: every open plan card checks its stored text, also while the text is folded. A plan
  that is not open no longer says "exact text kept", since nothing was checked for it.
- T5, after the review: three older test files (`config-setup`, `commit-record`, `items-guard`) now use the
  hook recorder of `tests/engine-kit.ts` instead of their own copies.
- T6: a gate row finds its fix through `sameFinding` and then the text it was opened with: the finding with
  its text, else the only finding of the rule and file, else no fix. By rule and file alone it could show
  the fix of another finding. Without a fix the card shows the lines around the place.
- T6: the code is drawn on the open Needs you card and in the Reader (`view/finding-code.tsx`,
  `inbox/pane.ts`). A fix or an excerpt over 4,000 characters and a path over 500 are left out, since the
  engine skips a whole pane that draws more than 100,000 characters.
- T7: one finding of the tab is open at a time. Every open gate row is a card in a section of its own,
  not a line on the finding's card, so a row without a finding shows too. A row or a manual finding that
  waits links to its card in Needs you.
- T7: the board's "2 files moved" and "failed to start" are left out, since no record holds them. The tab
  draws at most 10 reviewed branches and 30 findings and gate rows, and counts the rest.
- T7: the render hook is `findings/pane.ts`, the data `view/review-plan.ts`, and the code of a finding is
  shared with Needs you through `findings/code.ts`; these files are not in the task's list.
- The person decided on 2026-12-13 that only findings about how the panel behaves hold up a branch.
  Tidying of tests and comments is deferred and done in one pass before the last pull request.
- T10: `◆ N need you` is the count of the whole Needs you tab, not of the item, and is `?` when it cannot be
  read. It is kept by `pane-titles.ts`, a file outside the task's list, so drawing the band reads no file.
- T10: in a narrow terminal counts drop first, then red and waiting parts from the end; the dot keeps the
  colour of the whole row. Without an unmerged item of this session the band shows the facts it had before.
- T9: each finished branch folds to a line of its own, where the board folds a run of them into one. The
  legend stands once, at the top. "Start when T4 is done" and "fix round 2" are left out: the first comes
  with #57 and no record holds the second.
- T9: the tab draws at most 8 plans, 150 tasks and steps and 24 waves, and counts the rest. The data is in
  `view/tasks-plan.ts` and the render hook in `tasks/pane.ts`, files outside the task's list.
- T7: from the review of branch 4, a last seat that cannot be read is told in a toast (`seats.ts`).
- T6: a fix over 20 lines or 4,000 characters in a `review.json` is marked `isFixLong`, and the card says
  so. The file stays at version 2, and `skills/review/references/records.md` describes `fix`.
- T7: a gate row opens like a finding, and one finding or gate row of the tab is open at a time.
- T8: "N need you ›" stands once, at the top of the tab, with the count of the whole Needs you tab: the board
  cannot tell which item a question belongs to. It is `?` when the count cannot be read.
- T8: a stage that rests on facts nobody read is marked `?` in the warning colour, and a branch with such a
  fact never folds. The watch has a section of its own above the forge lines.
- T8: the tab draws at most 12 items, 60 branches and 12 other checkouts, and counts the rest. The data is in
  `view/work-plan.ts` and the render hook in `items/pane.ts`, files outside the task's list;
  `view/items.tsx` is gone.
- T9: two stacks of a plan with the same name no longer share a key, for which the engine refused the tab.
- T10, after the review: the band counts only agents whose checkout is one of the item's, and a forge host
  with no login leaves the stage marked `?`.
- T8, after the review: an item past the 60-branch limit still takes its stage and status from all its
  branches, and a folded run of merged and green branches says how many are which.
- The person chose on 2026-12-13 to keep T8, T9 and T10 in one pull request, though it is over the
  guideline for its size.
- T9, after the review: this session's plans stand with the newest unmerged one first, as in the Work tab,
  and only rows that are drawn count towards the limit of 150.
- T8 and T10, after the review: the band and the Work tab share one rule for what was read. Threads nobody
  read leave the stage marked `?` in both, and a pull request without CI counts as green and says
  "no CI result". Both count the top-level tasks without Review.
- T8, T9 and T10, after the next review: one function says whether the stage of an item was read, and the
  band and the Work tab both ask it. A limit on a list leaves out what matters least, such as merged
  branches and finished agents, instead of what comes last in the list.
- T8 and T10, after the review: a stage also counts as not read when the pull request of one of its
  branches cannot be looked up, because the worktree is gone or the forge was not read. This holds at
  build too for work without tasks.
- T11, branch `feat/workflow/60-workbench`, after the review: Escape in the Reader goes back to the docked tab
  also when it was opened from the Workbench, not to the Workbench as the task says. The engine gives a full
  seat only to what the person asks for with a command, a prompt or a press, so a Workbench opened after an
  Escape would land in the dock. The Reader has `w` for it instead. The tab to go back to is kept when one
  full seat opens from the other, and a full seat that opens closes the other one.
- T11: in two columns Work, Tasks and Review stand in the left one and Needs you in the right one. "N need
  you ›" is left out of the Workbench, and "Answer in Needs you ›" of a review line moves the focus and the
  ring to the card beside it, and opens no tab. An empty or unreadable column says so under its own heading.
- T11: of the docked tabs only Needs you has the `w` hint, also when it is empty, as the others have no hint line. The column
  of Needs you has the choice of Rendered or Source, and the choice is the one the Reader keeps.
- T11: the keys of branches on the Work and Tasks tabs join plan and branch with `:`, which a branch name
  cannot hold, so no two are equal. The data of the pane is in `workbench/pane.ts`.
