---
name: review-gate
description: A review that has to pass before the caller may continue - review a change with workflow:review (or a plan with an agent the caller names), log every finding with a disposition (fixed, deferred, rejected) in a ledger file, have the fixes made, re-review once against the ledger, and return pass or blocked. Use from workflow skills before committing, pushing or opening a pull request, or when asked for a gated review, a findings ledger, or proof that every review finding was dealt with.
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
| ledger | defaults to `.tasks/<branch, / replaced by +>/review-findings.md` (`plan-review-findings.md` for plans) |
| fixer | an implementer via `workflow:orchestrate`, or the lead agent once the user agrees |

Keep `.tasks/` out of git without touching `.gitignore`: if `git check-ignore -q .tasks`
fails, add `.tasks/` to the `info/exclude` file under `git rev-parse --git-common-dir`
(which also covers worktrees).

## Steps

1. **Review.** `code`: run `workflow:review` on the scope; each FAIL and each MANUAL
   line becomes a finding, identified by rule (or tool rule) plus `file:line`. `plan`:
   run the named agent and take its findings.
2. **Ledger first.** Before fixing anything, write one row per finding:
   `ID | finding | disposition | reason`. Dispositions are `Fixed` (`Incorporated` for
   plans), `Deferred` or `Rejected`; MANUAL items start as `Needs decision`.
3. Show the ledger and get the user's call on every `Needs decision` row.
4. Have the fixes made as the caller specified, updating the ledger as you go.
5. **Verify.** Repeat the same review on the same scope with the ledger at hand. Mark
   each row `Resolved`, `Partially resolved` or `Not addressed`; append anything new.
6. Fix whatever is new or not addressed and verify one more time. Still open after
   that: stop and take it to the user. No further loops.

## How findings are judged

- Each finding is acted on unless there is a stated reason not to, and each one is in
  the ledger; nothing disappears quietly.
- Being small is not a reason to skip; being cheap to fix is a reason to fix.
- Labels like "nit", "minor", "non-blocking" or "out of scope" are not reasons. A
  `Deferred` or `Rejected` row explains why the remaining risk is acceptable here, and a
  rejection cites evidence.
- Deferred findings are listed in the pull request description.

## Return

**pass** or **blocked**, the counts (fixed · deferred · rejected), and the ledger path.
