---
name: setup
description: 'Use when the person wants the workflow set up or configured for this project ("set up the workflow for this project", "configure the checks", "what should run before a commit", "make implementers run the tests before they commit"). Reads the project, asks only about what it cannot tell, and writes the optional .claude/workflow.toml through the write_config tool. The workflow works without that file.'
---

# Set up the workflow

The workflow works without any setup. This writes `.claude/workflow.toml` in the base checkout, with
one setting: `checks.commit`, a command that must pass before an implementer commits. Without it,
the done-when of each task is the check.

Loading this skill opens the setup. Only the main conversation can finish it: a subagent that
loads it cannot call `write_config`, so tell your caller to ask the person instead.

`write_config` joins your tools at the next turn, so it is missing in the turn that loads this
skill. Do the reading and the asking first. When you have no `write_config`, end the turn with
what you found and what will be saved; the mod wakes you to go on. Do not write the file another
way. If the tool is listed but not loaded, load it with ToolSearch.

## Read the project first

Look before you ask. Read, in the base checkout:

- build files and task runners: `justfile`, `Makefile`, `package.json` scripts, `Cargo.toml`,
  `pyproject.toml`
- CI workflows (`.github/workflows`, `.forgejo/workflows`): the commands a pull request must pass
- instruction files (`AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`): a command they name for checks

If `.claude/workflow.toml` is there, read it: a good file is the starting point, and its values
are the detected ones. A file that is wrong is for the person to fix by hand; say what is wrong
and stop.

## Choose the command

Pick the one command that checks a change fast enough to run on every commit: format check, lint
and the quick tests, not a release build. Prefer a command the repository already has, such as
a justfile recipe or a script, over one you made up.

Ask only when:

- nothing in the project names a check (a gap), or
- two sources name different ones, such as CI and a justfile (a conflict).

Ask as "Ask the user" in `workflow:orchestrate` says. Put the detected command first and say where
you found it, for example `just check (justfile, recipe check)`. Offer "no check" as the last
option. When one command is clear and agreed everywhere, do not ask: say what you found.

## Write it

Call `mcp__workflow__write_config` with `commit` set to the command, or to an empty string for
none. Leave `commit` out to keep what the file has now. The tool runs the command once in the base
checkout, and writes the file only when it exits with 0. The command goes through the Bash
permission rules first: the person may be asked to approve it, which shows the whole command. A
command must be one line without invisible or look-alike characters. If `.claude` or `workflow.toml` is a link, or the file changed while the command ran, it refuses and says so: tell the person, then call it again. When it refuses, its answer holds the command's
output: fix the command with the person, or ask for another, then call it again.

Never write `.claude/workflow.toml` yourself: a Write or Edit of it is refused. The setup is over
once the file is written. Tell the person the command that was saved, and that they can edit the
file by hand at any time.
