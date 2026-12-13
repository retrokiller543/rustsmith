---
name: review
description: 'Use when the person asks to review changes, a diff or a branch ("review my changes", "check this against our rules", "is this ready for a PR?"), when workflow:review-gate calls it, and before a change is called done or a pull request opened. Reviews a code change in two halves: runs the project''s own verification tools (format check, lint, type-check, tests, configured scanners), then checks the diff against every numbered rule it can affect (GENERAL-#, language constitutions such as RUST-#, the project''s P# rules and any un-numbered AGENTS.md / CLAUDE.md rules) through the reviewer subagents each rule''s enforcement tag routes it to. Reports PASS / FAIL / MANUAL per tool and per rule ID, and records the result in the worktree for the /work sidebar.'
---

# Review

Two halves: the project's tools, then the project's rules. Report everything, edit
nothing; offer fixes only after the report.

## 1. What to review

Unless told otherwise, the change set is everything uncommitted: staged, unstaged and
untracked. A named branch adds its commits since the merge base with its base branch (the
remote's default branch when no base is given and none is obvious). A commit range is
taken as given. A path restricts the set. Print the file list. If it is empty, say there
was nothing to review, record `verdict: empty`, and stop: an empty set is not a pass.

## 2. Tools

Never skip this half: conventions a tool enforces are only checked here.

Find the commands in the project's instructions, its build files (`justfile`, `Makefile`,
Cargo aliases, `package.json` scripts) or its CI workflows (`.github/workflows/`,
`.forgejo/workflows/`, `.gitea/workflows/`). Prefer the exact invocation CI uses, and run
for the affected code:

- formatter in check mode, and linter;
- compiler or type checker;
- any static analysis or security scanner the project configures;
- the tests that cover the change.

Each finding is reported under the tool and the tool's own rule name, with `file:line`. A
kind of tool the project lacks, or one that could not run, is listed as such, never as
clean.

## 3. Rules

**Collect.** Load `rules:constitution`, then the constitution skill of every other
installed plugin whose code the change touches (`rust-core:constitution` for Rust files,
and so on). Read the `P#` rules in the project's `AGENTS.md`, root and nested in the
changed directories. Un-numbered conventions in `AGENTS.md` / `CLAUDE.md` /
`CONTRIBUTING.md` become `[review]` rules labelled by file and topic
(`AGENTS.md: typed errors`). If `rules:constitution` is not installed, collect only the
project's files, route everything to whatever reviewer is installed, and say the rules
plugin is missing.

**Route** each rule by its tag, as the constitution's Enforcement section defines:

| Tag | Reviewer |
|---|---|
| `[review]`, `[manual]` in `<plugin>:constitution` | `<plugin>:reviewer` |
| `[review]`, `[manual]` on `GENERAL-#`, `P#` or an un-numbered rule | `rules:reviewer` |
| `[review: <plugin>:<agent>]` | that agent |

A rule whose reviewer is not installed is **not checked**: list it as such, never pass it.
A reviewer reports a rule with nothing to check in this change as **not applicable**: it is not a
finding, so it is neither fixed nor asked about.

**Run** in parallel, in one message:

- always `rules:reviewer` and `rules:bug-reviewer`;
- every other reviewer that owns at least one rule the change could affect, judged by
  its description and its rules; in doubt, run it.

Each reviewer starts with its constitutions preloaded (the `skills:` in its agent file).
With the `/work` mod (the `mcp__workflow__report_findings` tool exists), the mod appends
the project's `P#` rules it owns, and for `rules:reviewer` the instruction files to read
for un-numbered rules, to its prompt at spawn. Give each a `**Worktree:** <path>` line and
the change set: the file list, which the mod also reads to find nested `AGENTS.md` files,
and how to get the diff. A first review also gets the line `Report every place you find, each as
its own finding: later reviews read only the fixes.`, and a follow-up what "Follow-up" lists.
Nothing else.

Without the mod, also paste the `P#` rules each reviewer owns, with ID and tag, and the
un-numbered rules for `rules:reviewer`, labelled. With or without it, paste a rule tagged
for a reviewer whose `skills:` does not list the rule's constitution.

**Follow-up.** A review that checks fixes does not read the whole change again. Only a first
review does; `workflow:review-gate` says which one it is. For a follow-up, run:

- the reviewers that own a rule of a row that is not put aside;
- every other reviewer that owns a rule the changes since the last review could affect, with
  `rules:bug-reviewer` always among them when code changed.

Add this to each prompt, with the rows that reviewer owns:

```markdown
**Follow-up:** review only the fixes, not the whole change.
**Changes since the last review:** `git -C <worktree> diff <reviewed tree> <tree now>`
**Open rows:** <id, rule, file:line and finding, one per line, or none>
**Fixed earlier:** <rules, or none>
**Put aside, do not report:** <id, rule, file:line and finding, or none>

1. For each open row, report FAIL while the problem is there or what the user asked for is not
   done, else PASS for its rule. This also goes for a `[manual]` rule and for a row listed as
   already decided by the user.
2. Check the changes since the last review, and the code that uses what they changed, against your
   rules.
3. Report every rule named above under open rows and fixed earlier, also when it passes.
4. Code that did not change since the last review gives a finding only when something is lost,
   exposed or approved by mistake, or goes wrong in ordinary use. Begin its text with
   `Missed earlier:`.
```

The reviewed tree is `tree` in the worktree's `gate.json`, or its `head` when `tree` is null. Write
the tree now as the [records reference](references/records.md) ("Fingerprint") shows: it holds the
untracked files too, which a plain `git diff` leaves out.

The tools of section 2 run in full each time. Report the rule of each tool row in the ledger again
with `by: "tool:<name>"`, as `pass` once the tool no longer finds it: the gate refuses a review that
leaves out the rule of a row that is not put aside.

## 4. Report

**With the `/work` mod** (the `mcp__workflow__report_findings` tool exists), the mod does
the bookkeeping:

1. Report the tools once yourself: `report_findings` with `tools` (each `name`, `command`,
   `status`) and one finding per tool failure, `by: "tool:<name>"`.
2. Each reviewer reports through the same tool, and its answer to you is a work order: what
   to fix, what was not checked, and the questions that wait on the user. The work order lists
   them so you know what waits. Never ask the user about them: they are in the **Needs you**
   tab, and the answers arrive together as one message.
3. Your report is the work orders merged: what to fix, what was not checked, and how many
   questions wait on the user. The record holds the full table of this review for a pull request
   description; print it only when asked. After a follow-up it holds only what the follow-up
   reported, and the gate's ledger keeps the findings of every round. The pull request's review
   line comes from this record, so name there the rules only the first review covered.

The Review step is not done while a question waits on the user.

**Without the mod**, write one merged block, FAIL first, then MANUAL, NOT CHECKED, then PASS; rules by ID, tool
findings by tool and rule name:

```
GENERAL-2    FAIL         src/sync.rs:88       error from flush() discarded — propagate it with context
clippy       FAIL         src/sync.rs:17       clippy::redundant_clone — drop .clone()
test         FAIL         sync::retries_once   left: 2, right: 1
GENERAL-18   MANUAL       src/sync.rs          new retry path has no test — decide whether it needs one
P5           NOT CHECKED                       web:a11y-reviewer not installed
RUST-8       PASS
N/A: Security (GENERAL-7 to GENERAL-10)
Tools: fmt (cargo fmt --all -- --check), clippy (CI flags), test (cargo nextest run)
Not run: no security scanner configured
Reviewers: rules:reviewer, rules:bug-reviewer, rust-core:reviewer
```

Say which tools and reviewers ran and why any did not. Finish with one line: all clear, or
how many failures, manual decisions and unchecked rules remain. The block is meant to be
pasteable into a pull request description.

## 5. Record

With the mod, `review.json` is written for you. Without it, write `review.json` for the
worktree as [references/records.md](references/records.md) describes, every result line
included. Write it even when the review was run on its own, not from the gate.

## 6. After the report

When something failed, offer to fix it. Fixing is never part of the review. A finding
that keeps coming back and is not yet a rule can become one: offer `rules:author`.
