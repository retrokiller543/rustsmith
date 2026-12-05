---
name: review
description: Review a code change by running the project's own verification tools (format check, lint, type-check, tests, configured scanners) and checking the diff against the project's rules (AGENTS.md / CLAUDE.md, installed rule skills) through the workflow:reviewer subagent plus any other installed reviewer subagents that fit; produces one PASS / FAIL / MANUAL report per tool and per rule. Use when asked to review changes, a diff or a branch, from workflow:review-gate, and before calling a change done or opening a pull request.
---

# Review

Two halves: the project's tools, then the project's rules. Report everything, edit
nothing; offer fixes only after the report.

## What to review

Unless told otherwise, the change set is everything uncommitted: staged, unstaged and
untracked. A named branch adds its commits since the merge base with its base branch
(the remote's default branch when no base is given and none is obvious). A path
restricts the set. Print the file list. If it is empty, say there was nothing to
review; an empty set is not a pass.

## Tools

Never skip this part: conventions that a tool enforces are only checked here.

Find the commands in the project's instructions, its build files (`justfile`,
`Makefile`, Cargo aliases, `package.json` scripts) or its CI workflows
(`.github/workflows/`, `.forgejo/workflows/`, `.gitea/workflows/`). Prefer the exact
invocation CI uses, and run for the affected code:

- formatter in check mode, and linter;
- compiler or type checker;
- any static analysis or security scanner the project configures;
- the tests that cover the change.

Each finding is reported under the tool and the tool's own rule name, with `file:line`.
A kind of tool the project lacks, or one that could not run, is listed as such, never
as clean.

## Rules

Collect the rules from the sources in `workflow:orchestrate` ("Where rules come
from"), including nested instruction files in the changed directories, with each rule's
ID or short label and its full text. Leave out what a tool already enforces.

Then, in parallel and in one message:

- always `workflow:reviewer`, given the change set and every collected rule;
- any other installed reviewer subagent whose description fits the change (security,
  type design, a language plugin's reviewer), given the change set and the rules in its
  area. In doubt, include it.

Subagents only know what the prompt tells them, so include everything.

## Report

One merged block, FAIL first, then MANUAL, then PASS:

```
clippy                  FAIL    src/tz.rs:17          clippy::redundant_clone — drop .clone()
test                    FAIL    tz::parses_negative   left: Err, right: Ok(-0130)
AGENTS.md: typed errors FAIL    src/tz.rs:40          returns anyhow::Error — use OffsetError
AGENTS.md: tests        MANUAL  src/tz.rs             fallback path untested — decide if needed
AGENTS.md: no unwrap    PASS
Tools: fmt (cargo fmt --all -- --check), clippy (CI flags), test (cargo nextest run)
Not run: no security scanner configured
```

Name which tools and reviewers ran and why any did not. Finish with one line: all
clear, or how many failures and manual decisions remain. The block is meant to be
pasteable into a pull request description.

## After the report

When something failed, offer to fix it. Fixing is never part of the review.
