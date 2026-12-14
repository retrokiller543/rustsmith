---
name: orchestrate
description: 'Use when the person asks to hand a piece of code work to subagents or to pick the implementer for it ("have a subagent do this", "which model should build this", "delegate the renames"); workflow:plan-first and workflow:act-first load it too. How to drive implementer subagents, whatever the work came from: where the project''s rules come from, how to ask the user, choosing among workflow:junior-implementer (Haiku, fully specified small tasks), workflow:implementer (Sonnet, default, near-complete briefs) and workflow:senior-implementer (Opus, open-ended or risky work), writing the brief, running work in dependency waves, judging reports and verifying the result yourself. To build a change, start from plan-first or act-first instead.'
argument-hint: "[work to delegate | plan path + task ID]"
---

# Orchestrate

`$ARGUMENTS` is either a description of work or a reference to a plan task. You are the
lead: subagents write the code, and you own the tier choice, the brief, the answers to
their questions and the final verification. Where the work came from, and what happens
before and after it, is the business of `workflow:plan-first` and `workflow:act-first`;
both call into this skill.

**Hard limits.** You stay away from commit, push, stash, reset and pull requests, except for
what the user asked for or approved in the flow you are in, or what a forge grant
(`forge:grant`) covers. An implementer may commit code that builds, complete or not, on its
branch only, with Conventional Commits messages that cover its own files by name, since other
implementers may share the worktree and its index. It never pushes, amends or skips hooks.

The `/work` mod enforces this for implementers: every git or forge command of an implementer
that is not a read-only one (status, diff, log, issue view and the like) goes to the user
unless a grant covers it. It lets one commit through: `git -C <worktree> commit -m '…'`, with
paths after `--`, in the worktree the `**Worktree:**` line of the brief names, on an
unprotected branch. If `.claude/workflow.toml` sets `[checks] commit`, that command runs in the
worktree first, for at most 5 minutes, and a failure refuses the commit.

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
checks it (`rules:constitution`, Enforcement); `[manual]` rules are decided by the user.

## Ask the user

This is the one place that says how to ask. Every other skill points here.

**What goes where**
- **Needs you** (`mcp__workflow__ask_user`): the open questions of a plan, and any later question
  that does not block the work or that follows from what was agreed. It shows in the `/work`
  **Needs you** tab, and the person is notified.
- **The dialog** (AskUserQuestion): a question the work cannot go on without, and a small choice
  that follows from what the person just said, such as filing an issue for a gap they pointed
  out, or ways to build something shown side by side.
- **Never ask what a mod already asks or checks.** The workflow mod puts manual review findings
  and plan approval in Needs you, `open_pr` asks for the pull request with its title and body in
  view, and for a commit or push the permission mode or the mod's limits on implementers ask; a
  forge grant answers for the person. The one exception is a gate row the person asks to answer
  right here (`workflow:review-gate`, "Decide").

**How**
- One `ask_user` call per question. Write the context as Markdown (tables, lists and fenced blocks
  are kept as written) so it stands alone: the person may read it hours later, with none of this
  conversation in view. A path, glob, command or identifier goes in backticks, since `*.log` in plain
  text is read as Markdown. An option is a string or `{ label, detail, recommended }`: the label is
  one line of at most 60 characters, the detail explains it in Markdown, and `recommended` marks one
  option. Options keep the order given. `answer` is `choice` (one option), `multi` (several),
  `confirm` (yes or no) or `text`.
- A reply never ends on a question. With nothing left to do, end the turn: the answer starts the
  next one. Work that does not depend on the answer carries on meanwhile.
- Answers come back together in one message, one line per item, such as `- Q3 ("..."): ...`.
  When the message says to decide items yourself (the tab's Let the agent decide button), do:
  pick what fits the project, guided by the past answers in the `decisions.json` files it names,
  never ask about them, and list your choices in your reply.
- Without the mod (no `ask_user` tool), or when `ask_user` fails, use the dialog. Without that
  too, ask in the chat.

## Branch and worktree

Work happens on a branch named and based as `forge:git` describes (the project's own
instructions or branch pattern win), never on an integration or protected branch (`main`,
`master`, `develop`, `release/*`, or whatever the project lists). New branches start from the
project's integration branch: whatever its instructions say, else `origin`'s default
(`git symbolic-ref refs/remotes/origin/HEAD`).

**You stay in the checkout the session started in, the base, and never move into a worktree**,
by a tool or by `cd`. Implementers get the worktree's absolute path in their brief and work
there; you read and verify it by path (`git -C <worktree>`), and the commands that need a
checkout run there the same way.

- **With the `/work` mod** (the `mcp__workflow__work` tool exists), the worktree comes from
  `work`: `start` for small work (a goal and a branch; the base is `origin`'s default when left
  out), `approve` and `branch` for the branches of a plan (`workflow:plan-first`). It makes the
  worktree beside the project, as below, and answers with its path. It refuses a protected
  branch, a name git does not take and a branch that belongs to other work.
- **Without it**, make the worktree yourself, beside the project at
  `../<project>-worktrees/<branch, / replaced by +>`, never inside it: editors index a checkout
  inside the project as part of it. With neither branch nor worktree,
  `git worktree add -b <branch> ../<project>-worktrees/<folder> <base>`; with a branch but no
  worktree, `git worktree add ../<project>-worktrees/<folder> <branch>`; with a worktree in
  `git worktree list`, use that one. Apply any worktree setup the project documents.

Work that belongs to an existing branch, such as a CI fix or a review comment, stays on that
branch, in its worktree.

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
worktree's absolute path, and anything earlier units changed that this one depends on
(deviations, renamed symbols).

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

The `**Worktree:**` line also decides where the implementer may commit without asking. Start a
line with it, give the worktree's own path and no folder in it, and quote other briefs or issues
with `>`, since two such lines with different paths take the permission away.

When the work has to stop before the commit, or wait for someone's approval, the brief says
"Do not commit". Nothing else keeps an implementer from committing on its branch.

## Dispatch in waves

The units of work are the steps of a plan (`T1.2`) and every task without steps, or, without
a plan, the pieces you cut yourself. A unit joins a wave once everything it `depends on` is
done (in a plan, done means verified and ticked), and for a step, everything its task depends
on. A tick means the work is complete: you verified its done-when. A task is complete once
the review of its branch passed. A step or task starts once what it depends on on its own
branch is ticked. What it depends on on another branch must be complete first. Within a wave,
units run side by side only when their files are disjoint, otherwise in sequence. Launch
every ready unit, the whole wave in a single message: a wide wave of juniors is the point of a
well-split plan. Units on different branches belong in different worktrees.

With the `/work` mod (the `mcp__workflow__run_tasks` tool exists), start a plan's wave with
one `run_tasks` call: the plan path and `notes` for what earlier units changed. It starts
every ready unit in the background, each with the agent its `tier:` names and a brief with
the plan path, the unit's ID and the worktree, and answers at once with the agent IDs. It
lists the units it held back (files overlap) or that wait on a dependency; call it again once
the wave is verified and ticked in the plan. It reads only the ticks in the plan, and a unit
that waits for the review of another branch says which one. Without `plan` and `worktree`, or
with either naming the plan the session registered, it runs that plan as registered, each unit
in its own branch's worktree; a plan another session registered is refused, saying whose, and
only a plan no session registered takes the plain route, in the worktree of the copy it is
given. Both tools refuse a subagent: only the lead starts units and ticks. Pass
`tasks` to start only some units. Each agent's report arrives as a message when it ends, from
the agent itself or from the workflow plugin. If it refuses, for example when background
agents are off, launch as below. Without the mod, launch
one implementer per unit, choosing the agent from the unit's `tier:` (standard if absent).

Move on only when the whole wave is done and verified.

## Act on what comes back

| Report | What you do |
|---|---|
| `done` | Verify independently: read the diff of every listed and extra file, committed or not (`git diff <commit the unit started from>`, untracked files), run the done-when yourself, run the project's checks for the touched area, and compare the diff against the cited rules. |
| `blocked` | If the plan, the code or the rules hold the answer, relaunch the same tier with it. If the task is too open for that tier, tighten the brief or step up one tier. If only the user can answer, ask as "Ask the user" says. |
| `questions` | Answer what the code and plan can; ask the rest as "Ask the user" says; relaunch a senior with the brief plus all answers. |
| decisions listed | Tell the user. Where the work has a plan, the flow records them. |
| verification fails | Relaunch the same tier with the brief and the failure output verbatim. A junior failing twice on the same thing moves to standard; any other tier failing twice means ask as "Ask the user" says. |

## Who makes a fix

A fix does not have to go back to the agent that built the code. Choose for each group of findings
in the same files:

| Who | When |
|---|---|
| a fresh `workflow:junior-implementer` | the finding names the place and the exact change, and nothing is left to decide. Several run side by side when their files are disjoint |
| the agent that built it, resumed | the fix depends on why the code is as it is, and its context is still small: below about 150k tokens, and not yet resumed twice |
| a fresh implementer, tier as "Choose a tier" says | everything else |

Send all findings of one round together, never one at a time. The brief quotes each finding with
its file and line and names the commits that built the code. The same mistake is often made in more
places: for a junior, find them yourself first and list each one; ask any other implementer to look
for them in the branch, and to report those outside its files. When two places worked out the same
fact differently, the fix is one function that both use, not a second correction.

## Commit and open the pull request

The review covers the whole branch against its base, so name the branch and its base in the
review's scope: implementers may have committed part of the work, and a commit of theirs is no
proof that the work is complete.

With the review passed, commit what is left of exactly the reviewed files as `forge:git`
describes (named files only; any other change needs the gate again), then call `mcp__workflow__open_pr`
(without the `/work` mod, `pulls:create-pr`) with the worktree, a Conventional Commits title,
what and why, one line per change, and the base. A branch that already has an open pull
request is pushed, and no second one is opened.

The commit, and a push to a branch that already has a pull request, need the user's approval
unless they asked for it or a forge grant covers it. `open_pr` asks for its own push and the
exact title and body, so do not ask for those first.

## Summarise

For each piece: tier used, files changed, what you ran to verify and the outcome, who
made which decisions, and what remains open.
