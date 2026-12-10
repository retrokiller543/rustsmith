# Review and gate records

`workflow:review` and `workflow:review-gate` leave a machine-readable record of their last
run in the worktree, so the `/work` mod can show each worktree's review and gate state
without asking the session. The records are state, not history: each run replaces them.

## Where

`<worktree>/.tasks/<branch, / replaced by +>/`, kept out of git through `info/exclude`
(see `workflow:review-gate`). Detached HEAD: `.tasks/detached/`.

| File | Writer | Holds |
|---|---|---|
| `review.json` | the `/work` mod from `report_findings` calls, else `workflow:review` | the last review of this worktree |
| `gate.json` | `workflow:review-gate` | the last gate: its state and the findings ledger |
| `review-findings.md` | `workflow:review-gate` | the same ledger as a table, for people; regenerate it whenever `gate.json` changes |
| `decisions.json` | the `/work` mod | the user's answers to manual review lines and gate rows |

Write a file whole (to `<name>.tmp`, then `mv` over it), so a reader never sees half of
one. Write JSON with two-space indentation.

## Fingerprint

Both records carry the state of the worktree they describe, so a reader can tell when the
code moved on:

```bash
git rev-parse HEAD
{ git diff HEAD --binary -- . ':(exclude)docs/plans/*/questions.md*' ':(exclude)docs/plans/questions/'
  git ls-files --others --exclude-standard -- . ':(exclude)docs/plans/*/questions.md*' ':(exclude)docs/plans/questions/'
} | shasum -a 256 | cut -d' ' -f1
```

The excludes keep the `/work` mod's questions files out of the fingerprint: it writes them
while a review or gate is open, and that must not make either stale.

The first is `head`, the second `fingerprint`. A record whose `head` or `fingerprint` no
longer matches the worktree is stale.

## review.json

```json
{
  "version": 1,
  "branch": "feat/sync/42-retry-uploads",
  "head": "3f2c9e1…",
  "fingerprint": "9b1d…",
  "at": "2026-12-10T16:40:00Z",
  "scope": "working tree",
  "files": ["src/sync.rs", "src/sync/tests.rs"],
  "verdict": "failing",
  "results": [
    { "id": "GENERAL-2", "by": "rules:reviewer", "status": "fail", "file": "src/sync.rs", "line": 88, "text": "error from flush() discarded — propagate it with context" },
    { "id": "clippy::redundant_clone", "by": "tool:clippy", "status": "fail", "file": "src/sync.rs", "line": 17, "text": "drop .clone()" },
    { "id": "GENERAL-18", "by": "rules:reviewer", "status": "manual", "file": "src/sync.rs", "text": "new retry path has no test — decide whether it needs one" },
    { "id": "RUST-8", "by": "rust-core:reviewer", "status": "pass" },
    { "id": "P5", "by": "web:a11y-reviewer", "status": "not-checked", "text": "reviewer not installed" }
  ],
  "skipped": ["GENERAL-7", "GENERAL-8"],
  "tools": [
    { "name": "fmt", "command": "cargo fmt --all -- --check", "status": "ran" },
    { "name": "scanner", "status": "absent" }
  ]
}
```

- `scope`: `working tree`, `commits <base>..<head>`, or `branch since <base>`, plus
  ` in <path>` when a path narrowed it.
- `verdict`: `clear` (no fail, no manual, nothing not checked), `failing`, or `empty`
  (nothing to review; `results` is empty).
- `status`: `fail`, `manual`, `pass` or `not-checked`. `file` and `line` are present when
  the finding points at code.
- `summary` (optional): one line of at most 60 characters naming the problem alone; the
  Review tab shows it, or the first sentence of `text` when it is absent.
- `by`: the reviewer subagent, or `tool:<name>` for a tool finding.
- `tools[].status`: `ran`, `failed-to-run` (with `text`), or `absent` (the project has
  no such tool).

## gate.json

```json
{
  "version": 1,
  "kind": "code",
  "branch": "feat/sync/42-retry-uploads",
  "head": "3f2c9e1…",
  "fingerprint": "77ac…",
  "at": "2026-12-10T16:55:00Z",
  "issue": "#42",
  "state": "fixing",
  "rows": [
    { "id": "F1", "finding": "GENERAL-2 src/sync.rs:88 error from flush() discarded", "disposition": "fixed", "reason": "propagated with context", "verification": "resolved" },
    { "id": "F2", "finding": "GENERAL-18 src/sync.rs retry path untested", "disposition": "needs-decision", "reason": "", "verification": null }
  ]
}
```

- `kind`: `code` or `plan`.
- `state`: `ledger` (rows written, decisions outstanding), `fixing`, `verifying`, `pass`
  or `blocked`.
- `disposition`: `needs-decision`, `fixed`, `incorporated` (plans), `deferred` or
  `rejected`. `deferred` and `rejected` always carry a `reason`.
- `verification`: `null` until the verifying review, then `resolved`,
  `partially-resolved` or `not-addressed`.
- Row IDs are `F1`, `F2`, … in the order the findings were logged; a finding the
  verification adds takes the next number.

## decisions.json

Written by the `/work` mod when the user sends answers from the **Needs you** tab. A newer
answer to the same key replaces the older.

```json
{
  "version": 1,
  "decisions": [
    { "key": "review:GENERAL-18:src/sync.rs", "kind": "review", "id": "GENERAL-18", "subject": "src/sync.rs",
      "question": "new retry path has no test — decide whether it needs one", "answer": "fix it", "at": "2026-12-10T17:05:00Z" }
  ]
}
```

- `key`: `review:<rule id>:<file or empty>` or `gate:<row id>:<finding>`.
- A decided manual line is not asked again: the mod tells each reviewer it starts what was
  decided, and keeps a repeat off the tab and out of the verdict.
