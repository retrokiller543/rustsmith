---
name: review-gate
description: 'Use when a review has to pass before work goes on ("review this and don''t let me move on until every finding is dealt with", "keep a log of what you decided", "a gated review", "show that every finding was handled"), and from workflow skills before committing, pushing or opening a pull request. Reviews a change with workflow:review (or a plan with an agent the caller names), logs every finding with a disposition (fixed, deferred, rejected, needs decision) in a ledger before fixing anything, has the fixes made, checks only the fixes in at most two follow-up reviews, and returns pass or blocked. Records the gate in the worktree for the /work sidebar.'
---

# Review gate

The gate is open only when every finding carries a disposition and a second, verifying
review has run. Until then the caller does not commit, push or open a pull request.

## What the caller supplies

| Input | Meaning |
|---|---|
| kind | `code` or `plan` |
| scope | `code`: what `workflow:review` should look at (working tree, a set of commits, or the branch against its base). `plan`: the plan file plus the agent that reviews it |
| issue | optional reference |
| fixer | an implementer via `workflow:orchestrate`, or the lead agent once the user agrees |

The `gate` tool keeps the gate for you: it writes `gate.json` (the ledger) and
`review-findings.md` (`plan-review-findings.md` for plans, the same table for people) in
`.tasks/<branch, / replaced by +>/` of the worktree, and keeps `.tasks/` out of git. Never
write those files by hand: the mod checks `gate.json` against the digest it kept of what it
wrote, and refuses a hand-written or edited gate until you open it again, which starts a
fresh ledger. The format is in `workflow:review`'s
[records reference](../review/references/records.md).

## The `gate` tool

Every call takes an `action`, and optionally `worktree` (default: the session's
directory). A refusal comes back as an error that says what to do; read it and call again.

| Action | Inputs | What it does |
|---|---|---|
| `open` | `kind`, `issue` (one line); plan gates also `findings` | Opens the ledger, one row per finding. State `ledger`. Refused while a gate is still open: close it first |
| `decide` | `row`, `disposition`, `reason` | Records a disposition on one row; refused on a `needs-decision` row the user has not answered |
| `fixing` | none | Moves the gate to `fixing`; refused while a row is `needs-decision` |
| `verify` | plan gates: new `findings`; rows without a rule: `verdicts` | Checks the rows against the new review. State `verifying`. Refused while the review leaves out the rule of an open row |
| `close` | none | Sets `pass` or `blocked` |

- `findings` on a plan gate is a list of `{ id, status, text }`, with `id` optional (the
  plan reviewer's own label, put before the text) and `status` `fail`, `manual` or
  `not-checked`.
- `verdicts` is a list of `{ row, verification }`, with `verification` `resolved`,
  `partially-resolved` or `not-addressed`. Give one only for a row that has no rule
  (plan rows, and rows an older skill wrote). Code rows with a rule are checked against
  the review by the tool.
- A `code` `open`, `verify` or `close` needs a current review of the worktree. If the
  tool says there is none, run `workflow:review` and call again. `close` also needs the
  worktree as the last `verify` saw it: after any change, review and `verify` again.

## Steps

1. **Review.** `code`: run `workflow:review` on the scope. `plan`: run the named agent
   and take its findings.
2. **Open.** Call `gate` with `open`. For code the tool reads the findings from the
   review: each FAIL, MANUAL and NOT CHECKED line becomes a row before anything is fixed.
   FAIL rows start `open`; MANUAL and NOT CHECKED rows start `needs-decision`. With no
   rows, call `close` at once: the gate passes. `close` is refused when a
   reviewer reported a finding after `open`: call `fixing`, then `verify`.
3. **Decide.** Show the ledger. An `open` row is one to fix: leave it, and `verify` makes it
   `fixed` (`incorporated` on plans) once the new review no longer finds it. Call `decide`
   for each one you will not fix: `deferred` and `rejected` need a `reason`. A `needs-decision` row is never
   decided by you, even when the answer looks obvious: it shows in the `/work`
   **Needs you** tab, and the tool refuses `decide` on it until the user answered there.
   Writing `decisions.json` yourself settles nothing: the tool reads the answers the tab
   kept.
   The answers arrive together in one message, one line per item, such as
   `- Gate row F1 in <branch> ("<finding>"): defer`; record each with `decide`. The
   `reason` may be left out on such a row: the user's answer becomes it. A row the user
   left to you ("Decide these yourself") is decided by you, with your own `reason` for
   `deferred` and `rejected`.
   A manual finding the user already answered in the tab before `open` is not asked again: the
   reply names its row and the answer, and you record it with `decide` at once.
   Only when the user asks to answer a row right here, use the dialog (AskUserQuestion): open
   the question with `Gate row <id> in <branch>`, quote the row's finding word for word after
   it, as the Needs you tab does (`Gate row F1 in <branch> ("<finding>")`), or the answer does
   not count, and offer `fix it`, `defer` and `reject`. An answer that timed out does not count
   either. The mod settles the row from the answer the dialog returns, as if it had been given in the tab,
   so call `decide` afterwards. A dismissed dialog settles nothing; the row stays in the tab.
4. **Fix.** Have every fix of the round made in one go by the fixer the caller named; which
   implementer that is, `workflow:orchestrate` ("Who makes a fix") says. Fixes that no open answer
   can change may start at once. Call `fixing` once every `needs-decision` row is answered and
   recorded.
5. **Follow up.** Run `workflow:review` as a follow-up (its "Follow-up" section): the open rows and
   the changes since the last review, never the whole change again. For a plan, the same agent
   checks its findings against the changed plan. Then call `verify`. Anything new becomes a new
   row; decide it as in step 3. A finding is the same as a row when its rule and file match and
   its text is equal or it sits within 3 lines of where the row's line moved to. A review that
   reports the rule of an open row nowhere cannot show it fixed, so `verify` refuses it and names
   those rules: run the reviewers that own them, then call `verify` again.
6. **Close.** Call `close` as soon as `verify` has run and every row is settled. If something that
   blocks is still open, fix it, follow up and `verify` once more first. One first review and two
   follow-ups is the limit: do not start a third, and do not hold `verify` back to get one. With
   something that blocks still open after that, `close` gives `blocked`: stop and take it to the
   user as `workflow:orchestrate` ("Ask the user") says.

When every row is put aside and nothing was changed, there is nothing to follow up: call `fixing`,
then `verify` on the review you have, then `close`. `close` without `verify` gives `blocked`.

A manual review finding that an open gate holds is answered once, on its gate row. The
`/work` **Needs you** tab lists the row and not the review line; once the user's answer
arrives, record it with `decide`, the `reason` left out unless you add to it. A row left
to you needs your `reason`; a row with no answer yet is refused.

## How findings are judged

- Each finding is acted on unless there is a stated reason not to, and each one is in the
  ledger; nothing disappears quietly.
- This is how you judge the `open` rows and the rows the user left to you. Any other
  `needs-decision` row follows the user's answer.

  | Finding | What you do |
  |---|---|
  | A finding on a plan | Blocks when an implementer would build the wrong thing or have to guess; else `deferred` |
  | A rare fault: it takes an unusual state (more items than a limit, a broken file, a service that is down) and nothing is lost, exposed or approved by mistake | `deferred`, for the issue |
  | Tidying that no tool of the project fails on: repeated code or test set-up, blank lines, where variables are declared, comment placement, missing doc comments, names, file length | `deferred`, for the tidying pass |
  | Everything else, such as wrong behaviour in ordinary use, anything lost, exposed or approved by mistake, a missing or misleading test, a failing tool, or a broken rule on errors, types, dependencies or the project's own `P#` | Blocks: fix it in this gate |

- The **tidying pass** is made once per stack, on its top branch, before that branch's first
  review: it fixes what the gates of the branches below deferred. Tidying that the first review of
  the top branch finds, or of work with one branch, stays `open` and goes with the other fixes of
  that round. Found later than that, it goes into the issue, so it never costs a follow-up.
- The **issue** collects the rare faults and the tidying found too late. After the last gate of the
  work, draft one issue for all of them through `issues:create-issue`, which asks the user to
  approve it. With nothing collected there is none.
- Labels like "nit", "minor" or "out of scope" are not reasons. The reason of a `deferred` row says
  which line of the table it is and why nothing goes wrong meanwhile. A rejection cites evidence.
- Deferred findings are listed in the pull request description.

## Return

**pass** or **blocked** (also the final `state`), the counts
(fixed · deferred · rejected), and the ledger path the tool reported.

The gate records the git tree of the files it passed on, so committing exactly those files
keeps it current for `open_pr`.
