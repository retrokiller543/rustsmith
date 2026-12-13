---
name: author
description: 'Use when the person asks to add a rule, convention or review criterion, to make a recurring review finding a rule, to number a project''s rules, or to add, split or fix a reviewer. Adds, changes, retags, renumber-proofs or removes a numbered rule - a P# project rule in a repository''s AGENTS.md, or a <PREFIX>-# rule in a plugin''s constitution skill (skills/constitution/SKILL.md) - and creates or changes the reviewer subagents the enforcement tags route rules to. Also turns a project''s un-numbered AGENTS.md / CLAUDE.md conventions into P# rules.'
argument-hint: "[rule text | AGENTS.md | plugin]"
---

# Author rules

The tags and the ID scheme are defined in `rules:constitution` (Enforcement, Project
rules); load it first. Read the target file, and every reviewer its tags name, in full
before editing.

## 1. Is it a rule, and whose?

- **A tool can check it?** Formatter, linter, type checker, scanner, test: configure the
  tool in the project instead and tell the user; the review runs tools separately.
- **Where it belongs:**

  | Applies to | Goes in |
  |---|---|
  | one repository | `P#` in that repository's root `AGENTS.md` (or a nested one for a directory) |
  | every project in one language or kind | that plugin's `skills/constitution/SKILL.md` |
  | every project | `rules:constitution` (`GENERAL-#`) |

- **Long guidance?** Keep the rule to one or two lines. Detail and examples go in a
  separate skill or reference the rule points to.

## 2. Write it

A list item under the `##` section for its topic, written as an instruction:

```markdown
- **P7** Do X. Never Y, because Z. — `[review]`
```

- **ID:** the next unused number. Find the highest ever used, history included, so a
  retired number is never reused:

  ```bash
  git log -p -- <file> | grep -oE '\*\*(P|<PREFIX>-)[0-9]+\*\*' | grep -oE '[0-9]+' | sort -n | tail -1
  ```

- **Tag:** exactly one, at the end after ` — `: `[review]`, `[review: <plugin>:<agent>]`
  or `[manual]`. Use `[manual]` when the rule needs intent or a trade-off a diff cannot
  show; it stays a human decision, by design.
- **Reviewer:** the tagged reviewer must be installed and its description must cover the
  rule. `P#` and `GENERAL-#` `[review]` rules go to `rules:reviewer`; rules about how the code
  behaves when it runs to `rules:bug-reviewer`; security rules to `rules:security-reviewer`.
  A plugin constitution with `[review]` or `[manual]` rules needs its own
  `agents/reviewer.md`.

## 3. Change or remove

- New wording keeps the ID. If the meaning changes so much that old review reports would
  mislead, retire the ID and add a new rule.
- Removing deletes the line; its number is retired.
- Retagging: check the new reviewer exists and covers the rule.

## 4. Number a project's rules

For an `AGENTS.md` / `CLAUDE.md` with prose conventions: list each checkable convention,
propose a `P#` line and tag for each (and which to drop because a tool covers them), and
show the list. After the user approves, add a `## Rules` section to `AGENTS.md`. Keep
explanatory prose that is not a rule where it was.

## 5. A plugin constitution or reviewer

- **Constitution:** `plugins/<plugin>/skills/constitution/SKILL.md`, `name: constitution`;
  the description names the prefix (`RUST-#`), the topics and the code covered, says
  "Load before writing, changing or reviewing <that code>, and whenever a <PREFIX>- rule
  ID comes up", and that it applies in addition to `rules:constitution`. Pick a prefix no
  other plugin uses. Add `rules` to the plugin's `dependencies`.
- **Reviewer:** follow [references/reviewers.md](references/reviewers.md).

## 6. Check

- IDs unique and increasing within the file; exactly one tag per rule.
- Every reviewer a tag names exists under that exact `<plugin>:<agent>`.
- In this marketplace: `claude plugin validate plugins/<plugin>`.
- Commit only when asked, as `forge:git` describes: `feat(<plugin>): add RUST-23 …`,
  `docs(agents): add P7 …` in a project.
