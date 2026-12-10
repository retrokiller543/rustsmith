---
name: orchestrate
description: Use for any request to implement, add, fix, refactor or otherwise change code that is bigger than a quick edit ("build the CSV export", "fix the timezone bug", "add a /health endpoint"), with or without a saved plan, and whenever code work should be delegated to a subagent or a model/implementer must be chosen. Routes the work to one of three implementer subagents by how much is left undecided - workflow:junior-implementer (Haiku) for fully specified small tasks, workflow:implementer (Sonnet, default) for near-complete briefs, workflow:senior-implementer (Opus) for open-ended or risky work - then writes the brief, dispatches, resolves blocks and questions, and verifies the result itself. Make one- or two-line local edits directly instead. Whole saved plans go through workflow:implement, which applies this skill per task.
argument-hint: "[work to delegate | plan path + task ID]"
---

# Orchestrate

`$ARGUMENTS` is either a description of work or a reference to a plan task. You are the
lead: subagents write the code, and you own the tier choice, the brief, the answers to
their questions and the final verification. A whole saved plan is run by
`workflow:implement`, which calls back into this skill for each task.

**Hard limits.** You and every implementer stay away from commit, push, stash, reset
and pull requests. The `/work` mod enforces this for implementers: every git or forge
command of an implementer that is not a read-only one (status, diff, log, issue view and
the like) goes to the user unless a forge grant (`forge:grant`) covers it. Design calls
that belong to the user go to the user.

## Where rules come from

Throughout this plugin, "the project's rules" means:

- the numbered constitutions: `rules:constitution` (`GENERAL-#`) and the constitution
  skill of every installed plugin whose code the change touches, such as
  `rust-core:constitution` (`RUST-#`). Each is optional; a missing one simply adds no
  rules;
- the project's `P#` rules and other conventions in `AGENTS.md` / `CLAUDE.md` (root and
  in the directories being changed) and `CONTRIBUTING.md`;
- the language skills behind the constitutions, for detail and examples (such as
  `rust-core:rust`);
- the checks the project actually runs (format, lint, type-check, tests), taken from its
  instructions, build files or CI.

Refer to a rule by its ID (`GENERAL-2`, `RUST-8`, `P3`); an un-numbered convention by file
and a short label, e.g. `AGENTS.md: typed errors`. Each rule's enforcement tag says who
checks it (`rules:constitution`, Enforcement); `[manual]` rules are decided by the user. To put a question to them without blocking work
that doesn't depend on it, call `mcp__workflow__ask_user`. It shows in the `/work` **Needs you**
tab with a push notification. The user's answers come back together in one message, one line
per item, such as `- Q3 ("…"): …`. When the message says to decide items yourself (the
tab's Let the agent decide button), do: pick what fits the project, guided by the past answers in the
`decisions.json` files it names, never ask about them, and list your choices in your reply.

## Choose a tier

Go as low as the brief allows without the agent having to guess.

| | junior | standard | senior |
|---|---|---|---|
| Agent | `workflow:junior-implementer` | `workflow:implementer` | `workflow:senior-implementer` |
| Model | Haiku | Sonnet | Opus |
| Input | exact steps, nothing open | files, approach, rules, done-when | goal, constraints, done-when |
| May decide | nothing | small gaps the code makes obvious | the design, or it asks first |

Use **junior** only if every one of these holds: all files are named; two developers
given the brief would produce the same code; a pattern to copy is named; the done-when
is a command; the task is small or medium; no question is open.

Use **senior** when the destination is clear but the route is not: competing designs,
unfamiliar or cross-cutting code, concurrency, migrations, security, or a plan that is
deliberately rough.

Everything else is **standard**.

If a few minutes of your own reading would make a brief concrete enough for a cheaper
tier, do that instead of escalating. Inside a plan, the `tier:` field of the task or step
(`T1.2`) wins.

## Brief the agent

For a plan task or step, the brief is the plan itself: pass the plan path, its ID, the
worktree's absolute path, and anything earlier tasks changed that this one depends on.

Without a plan, put this in the prompt:

```markdown
**Branch:** <branch name>
**Worktree:** <absolute path of the checkout>
**Goal:** the change and the reason for it
**Context:** files to read, code to reuse
**Constraints:** rules that apply, things that must stay unchanged
**Steps:** (junior only) every edit, per file, in order
**Done when:** a passing test, a command's output, an observable behaviour
```

Juniors get every identifier and value spelled out; seniors get the goal and the
fences, not a design. The worktree path is always absolute, because the `/work` sidebar
uses it to place each running implementer under its checkout.

## Dispatch

Launch the chosen agent. Work items whose files do not overlap can go out together in a
single message; items on different branches belong in different worktrees (see
`workflow:plan`, "Pick the branch and checkout").

## Act on what comes back

| Report | What you do |
|---|---|
| `done` | Verify independently: read the diff of every listed and extra file (`git diff`, untracked files), run the done-when yourself, run the project's checks for the touched area, and compare the diff against the cited rules. |
| `blocked` | If the plan, the code or the rules hold the answer, relaunch the same tier with it. If the task is too open for that tier, tighten the brief or step up one tier. If only the user can answer, ask. |
| `questions` | Answer what the code and plan can; batch the rest to the user; relaunch a senior with the brief plus all answers. |
| decisions listed | Tell the user. In a plan, record them under `## Deviations`. |
| verification fails | Relaunch the same tier with the brief and the failure output verbatim. A junior failing twice on the same thing moves to standard; any other tier failing twice means stop and ask. |

## Summarise

For each piece: tier used, files changed, what you ran to verify and the outcome, who
made which decisions, and what remains open.
