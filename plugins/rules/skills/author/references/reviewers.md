# Reviewer subagents

Copy the shape of an existing one: `rules:reviewer` (`plugins/rules/agents/reviewer.md`)
for a default reviewer, `rules:security-reviewer` or `rules:bug-reviewer` for a focused
one that takes rules from any plugin.

## Default or focused?

- **Default:** `agents/reviewer.md`, `name: reviewer`, addressed as `<plugin>:reviewer`.
  Every plugin whose constitution has `[review]` or `[manual]` rules needs one. It checks
  that constitution's `[review]` and `[manual]` rules.
- **Focused:** `agents/<focus>-reviewer.md`, addressed as `<plugin>:<focus>-reviewer`. It
  checks only rules tagged `[review: <plugin>:<focus>-reviewer]`, from any constitution.
  Worth it only when a set of rules needs a different way of reading the code, such as
  tracing untrusted input.

## Frontmatter

```yaml
---
name: reviewer
description: Checks changes to <code it covers> against the <Name> constitution's [review] and [manual] rules (<PREFIX>-#: <topics>). Run by workflow:review. Read-only.
tools: Read, Grep, Glob, Bash
skills:
  - <plugin>:constitution
---
```

- `tools` is always `Read, Grep, Glob, Bash`: reviewers never edit.
- `skills` preloads the constitution into the reviewer's context, as `<plugin>:<skill>`. A
  focused reviewer lists every constitution that tags rules for it: tagging a rule in
  another plugin's constitution for it means adding that constitution to its `skills`
  (Claude Code skips an entry whose plugin is not installed).
- The description says **which rules** and **which changes**: `workflow:review` reads it
  to decide whether to run the reviewer.

## Body

In this order:

1. One line on what it checks, and "Do not edit files."
2. **Your rules:** its constitution is preloaded; which tags are its own; project `P#`
   rules with those tags arrive in the prompt (appended by the `/work` mod, or pasted by
   the review skill); with the constitution missing from its context, say so and stop;
   skip rules tagged for others.
3. **Check:** rules only, never tool findings; read the rules, then the change set and
   the code around it; rule by rule; `[review]` → PASS or FAIL, `[manual]` → MANUAL with
   the question for a human.
4. **Report:** `ID  PASS|FAIL|MANUAL  file:line  finding — fix`, then `N/A:` for skipped
   topics, with an example using this plugin's IDs. Every FAIL has `file:line` and a fix.

What a follow-up review checks is not in the agent file: `workflow:review` puts it in the prompt.

A reviewer holds **no criteria of its own**: never list rules in the agent file. To
change what is checked, change the rules or their tags.

Renaming a reviewer changes its address: update every tag naming it in the same change
(`grep -rn '<plugin>:<old-name>' plugins`).
