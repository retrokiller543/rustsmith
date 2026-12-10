---
name: review-gate
description: A review that has to pass before the caller may continue - review a change with workflow:review (or a plan with an agent the caller names), log every finding with a disposition (fixed, deferred, rejected, needs decision) in a ledger before fixing anything, have the fixes made, re-review once against the ledger, and return pass or blocked. Records the gate in the worktree for the /work sidebar. Use from workflow skills before committing, pushing or opening a pull request, or when asked for a gated review, a findings ledger, or proof that every review finding was dealt with.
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

The gate's files live in `.tasks/<branch, / replaced by +>/` in the worktree: `gate.json`
is the ledger, `review-findings.md` (`plan-review-findings.md` for plans) the same table
for people, regenerated whenever `gate.json` changes. The format is in
`workflow:review`'s [records reference](../review/references/records.md).

Keep `.tasks/` out of git without touching `.gitignore`: if `git check-ignore -q .tasks`
fails, add `.tasks/` to the `info/exclude` file under `git rev-parse --git-common-dir`
(which also covers worktrees).

## Steps

Update `gate.json` (its `state`, `head`, `fingerprint` and rows) at every step, so the
sidebar always shows where the gate stands.

1. **Review.** `code`: run `workflow:review` on the scope; each FAIL, MANUAL and NOT
   CHECKED line becomes a finding, identified by rule ID (or tool rule) plus `file:line`.
   `plan`: run the named agent and take its findings.
2. **Ledger first.** Before fixing anything, write one row per finding:
   `ID | finding | disposition | reason`. Dispositions are `fixed` (`incorporated` for
   plans), `deferred` or `rejected`; MANUAL and NOT CHECKED items start as
   `needs-decision`. State `ledger`.
3. Show the ledger and get the user's call on every `needs-decision` row. A
   `[manual]` rule is never decided by you, even when the answer looks obvious. Once
   `gate.json` is written, each such row also shows in the `/work` **Needs you** tab. The
   user's answers arrive together in one message, one line per item, such as
   `- Gate row F1 in <branch> ("<finding>"): defer`; record each in its row.
4. Have the fixes made as the caller specified, updating rows as they land. State
   `fixing`.
5. **Verify.** Repeat the same review on the same scope with the ledger at hand. Mark
   each row `resolved`, `partially-resolved` or `not-addressed`; append anything new.
   State `verifying`.
6. Fix whatever is new or not addressed and verify one more time. Still open after that:
   state `blocked`, stop and take it to the user. No further loops.

## How findings are judged

- Each finding is acted on unless there is a stated reason not to, and each one is in the
  ledger; nothing disappears quietly.
- Being small is not a reason to skip; being cheap to fix is a reason to fix.
- Labels like "nit", "minor", "non-blocking" or "out of scope" are not reasons. A
  `deferred` or `rejected` row explains why the remaining risk is acceptable here, and a
  rejection cites evidence.
- Deferred findings are listed in the pull request description.

## Return

**pass** or **blocked** (also written as the final `state`), the counts
(fixed · deferred · rejected), and the ledger path.
