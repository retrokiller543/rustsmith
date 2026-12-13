# Review and gate records

`workflow:review` and `workflow:review-gate` leave a machine-readable record of their last
run in the worktree, so the `/work` mod can show each worktree's review and gate state
without asking the session. The records are state, not history: each run replaces them.

## Where

`<worktree>/.tasks/<branch, / replaced by +>/`, kept out of git through `info/exclude` by the mod
(see `workflow:review-gate`). Detached HEAD: `.tasks/detached/`.

| File | Writer | Holds |
|---|---|---|
| `review.json` | the `/work` mod from `report_findings` calls, else `workflow:review` | the last review of this worktree |
| `gate.json` | the `/work` mod from `gate` calls, only | the last gate: its state and the findings ledger |
| `review-findings.md` | the `/work` mod from `gate` calls | the same ledger as a table, for people; rewritten whenever `gate.json` changes |
| `decisions.json` | the `/work` mod | the user's answers to manual review lines and gate rows |

The mod writes each file whole, so a reader never sees half of one. When
`workflow:review` writes `review.json` itself, it does the same: to `<name>.tmp`, then
`mv` over it, JSON with two-space indentation.

## Fingerprint

Both records carry the state of the worktree they describe, so a reader can tell when the
code moved on:

```bash
git rev-parse HEAD
{ git diff HEAD --binary -- . ':(exclude).tasks/'
  git ls-files --others --exclude-standard -- . ':(exclude).tasks/'
} | shasum -a 256 | cut -d' ' -f1
```

The reviewed tree, which `open` and `verify` write into `gate.json` as `tree`, comes from a
temporary index beside the worktree's own, so the real index is not changed:

```bash
index=$(git rev-parse --path-format=absolute --git-path workflow-gate.index)
git read-tree -m --index-output="$index" HEAD
GIT_INDEX_FILE="$index" git add -A -- .
GIT_INDEX_FILE="$index" git rm -r -q --cached --ignore-unmatch -- .tasks
GIT_INDEX_FILE="$index" git write-tree
rm -f "$index"
```

The exclude keeps `.tasks/` out of the fingerprint, even before `info/exclude` lists it: the `/work`
mod writes its questions files there while a review or gate is open, and that must not make either stale.

The first is `head`, the second `fingerprint`. A record whose `head` or `fingerprint` no
longer matches the worktree is stale. The fingerprint holds only the names of untracked files, so
the `/work` mod also compares the content of those files with the blobs of a gate's `tree`
(`git ls-tree -r -z` against `git hash-object`): a gate whose head and fingerprint match is stale
when one differs or is missing from the tree, and unknown when git fails. It only reads.

## review.json

Version 2 adds the status `not-applicable`; the mod still reads version 1 and writes version 2.
Any other version reads as no review.

```json
{
  "version": 2,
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
- `status`: `fail`, `manual`, `pass`, `not-checked` or `not-applicable` (a rule with nothing
  to check in this change: not a finding, never listed to fix or to decide). `file` and `line`
  are present when the finding points at code.
- `summary` (optional): one line of at most 60 characters naming the problem alone; the
  Review tab shows it, or the first sentence of `text` when it is absent.
- `fix` (optional): the fix as one unified-diff hunk, at most 20 lines and 4,000 characters.
  The mod leaves out a longer one when `report_findings` records it and says so in its
  reply; a longer one that a `review.json` holds anyway is not shown by a reader: the card
  shows the lines around the finding's place instead and says the fix was too long, while the
  file keeps the text, and a later report merged into the record keeps it too. The version
  stays 2, and a file without `fix` reads as no fix.
- `by`: the reviewer subagent, or `tool:<name>` for a tool finding.
- `tools[].status`: `ran`, `failed-to-run` (with `text`), or `absent` (the project has
  no such tool).

## gate.json

Only the `gate` tool writes `gate.json`. Each time, it first keeps the SHA-256 of the exact
text it writes in the mod's own store (key `workflow:gate:<main worktree>`, one entry per
branch), which no agent can write. A `gate.json` whose digest differs from the kept one,
or with none kept (a hand-written file or one an older skill wrote), is refused by every
`gate` action except `open`, which starts a fresh ledger over it. Such a file also puts no
rows in **Needs you** and hides no manual review line there.

Version 2 adds the disposition `open`; the mod still reads version 1 and writes version 2, so
an older mod, which would read `open` as `needs-decision`, ignores the file. Any other version
reads as no gate.

```json
{
  "version": 2,
  "kind": "code",
  "branch": "feat/sync/42-retry-uploads",
  "head": "3f2c9e1…",
  "fingerprint": "77ac…",
  "tree": "9c1e…",
  "at": "2026-12-10T16:55:00Z",
  "issue": "#42",
  "state": "fixing",
  "rows": [
    { "id": "F1", "rule": "GENERAL-2", "file": "src/sync.rs", "line": 88, "status": "fail", "finding": "GENERAL-2 src/sync.rs:88 error from flush() discarded", "disposition": "fixed", "reason": "propagated with context", "verification": "resolved" },
    { "id": "F2", "rule": "GENERAL-18", "file": "src/sync.rs", "line": null, "status": "manual", "finding": "GENERAL-18 src/sync.rs retry path untested", "disposition": "needs-decision", "reason": "", "verification": null }
  ]
}
```

- `kind`: `code` or `plan`.
- `head`, `fingerprint`: the worktree as the last `open` or `verify` saw it; `decide`
  and `fixing` keep them. A `code` gate closes only while the worktree still matches
  them and its review is current.
- `tree`: the git tree of the reviewed files, the worktree as `git add -A` would stage it
  without `.tasks/`, written with `head` and `fingerprint` by `open` and `verify`; null when
  git could not write it and on older gates. A gate also counts as current while the worktree
  is clean and `HEAD^{tree}` equals `tree`, so committing exactly what was reviewed keeps it
  current.
- `issue`: one line.
- `state`: `ledger` (rows written, decisions outstanding), `fixing`, `verifying`, `pass`
  or `blocked`.
- `disposition`: `open`, `needs-decision`, `fixed`, `incorporated` (plans), `deferred` or
  `rejected`. A row starts `open` when its finding was a FAIL, else `needs-decision`. An
  `open` row becomes `fixed` (`incorporated` on plans) when `verify` finds it resolved or
  `decide` says so; nothing sets a row back to `open`. Gates opened before `open` existed
  hold rows that started `fixed`, which verify and close the same way. `deferred` and `rejected` always carry a `reason`. A
  `needs-decision` row takes a disposition only once the user answered it in the
  **Needs you** tab, or left it to the agent there. `decide` reads that answer from the
  mod's own store, never from `decisions.json`, which an agent could write. Any other
  value reads as `needs-decision`.
- `finding`: one line; the mod makes every line break in a finding a space.
- `rule`, `file`, `line`: where the finding points; `null` when it does not. Gates
  written by older skills lack them and read as `null`, but the `gate` tool refuses such
  a gate until it is opened again (see above). Rows without a rule, as on plan gates, are
  verified through `verdicts`.
- `status`: how the review reported the finding: `fail`, `manual` or `not-checked`;
  `null` on rows older skills wrote. On verify, a row with a rule stays unresolved while the
  new review fails, or reports as not checked, the finding the row stands for: same rule,
  same file (followed through a rename), and equal text or a line within 3 of where the
  row's line moved to, found by comparing the hunks of `git diff` between the tree the gate
  last reviewed and the tree now: rows follow their code, and their `file` and `line` are
  updated on every verify (`finding` never changes, since the person's answers are keyed on
  it). A finding of that rule that no row stands for gets a row of its own. A row put aside
  (`deferred` or `rejected`) stands for at most one finding, only by equal text or by a line
  within 3 of its own, never for one that only looks like it by rule and file. A MANUAL line
  stands only for a row whose `status` is `manual` or `null`. A row that verified `resolved`
  stands only for such a MANUAL line that comes again, and stays resolved. When a row cannot be told from a finding (a `not-checked` result,
  with or without a file, or a failing one without a line), it stays `not-addressed`, and a
  `not-checked` result opens no row of its own while it covers one. When the movement of lines is
  unknown (the gate has no reviewed tree, or git could not write or diff the trees), `verify`
  still runs and says so in its reply: a row stays `not-addressed` while a finding of its rule
  and file fails, takes the file and line of the finding with equal text or of the only finding
  of its rule and file when the row or that finding has no line, and otherwise loses its line, so the next verify is cautious. A rule
  reported MANUAL again never keeps a row open. `verify` is refused while the review reports the
  rule of a row that is not `deferred` or `rejected` nowhere, in any status or file: run the
  reviewers that own it, then call `verify` again.
- `verification`: `null` until the verifying review, then `resolved`,
  `partially-resolved` or `not-addressed`; any other value reads as `null`. `deferred`
  and `rejected` rows keep `null`: they count as settled at close.
- Row IDs are `F1`, `F2`, … in the order the findings were logged; a finding the
  verification adds takes the next number.

## decisions.json

Written by the `/work` mod when the user sends answers from the **Needs you** tab. A newer
answer to the same key and question replaces the older, so two findings of one rule and file each
keep their answer.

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
- An answer to a gate row that has a rule is also recorded under the `review` key of its
  rule and file, so the review line the row stood for is not asked again once the gate
  closes.
- A decided manual line is not asked again: the mod tells each reviewer it starts what was
  decided, and keeps a repeat off the tab and out of the verdict.

`decisions.json` is the copy people and reviewers read. The answers to gate rows and manual
review lines, YOLO included, are kept in the mod's own store, keyed by branch and the
repository's main worktree, and `decide` reads only that. When the store cannot take them, the
user is told in a toast: a gate row stays unanswered on the tab, and a review line is recorded
but may be asked again by the gate.

The mod also keeps each answer in its own store, keyed by the repository's main worktree,
so other branches of the repository are offered it as "Same as before" when a similar
line of the same rule waits on them. YOLO answers are not kept there. A write there that
fails is reported in a toast.
