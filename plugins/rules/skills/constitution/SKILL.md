---
name: constitution
description: 'Use before writing, changing or reviewing code in any project, and whenever a GENERAL- or P# rule ID or an enforcement tag comes up. Holds the general rules for every project in any language (GENERAL-#) - correctness and errors, security, dependencies, code shape, testing and compatibility - plus the enforcement tags ([review], [review: <plugin>:<agent>], [manual]) and the P# project rules in AGENTS.md that every constitution uses.'
---

# General constitution

Rules for every project. Other installed plugins add their own constitution skill
(`<plugin>:constitution`, such as `rust-core:constitution` for Rust); a project adds its
own rules as `P#` in its `AGENTS.md`. All of them apply to code you write, so load every
installed constitution whose code the change touches. Where a `P#` rule contradicts a rule
here, the project wins.

Constitutions hold no lint rules: anything a formatter, linter, type checker or other tool
can check lives in that tool's configuration, and the review runs those tools separately.
Code that already breaks a rule is a finding only where the change touches it.

## Correctness and errors

- **GENERAL-1** Handle every case the change introduces, including empty, missing and
  boundary values, and keep invariants intact on every path.
  — `[review: rules:bug-reviewer]`
- **GENERAL-2** Never hide a failure: no swallowed errors, silent fallbacks or ignored
  results. Handle an error, or propagate it with context. — `[review: rules:bug-reviewer]`
- **GENERAL-3** Use strictly typed errors that callers can match on. Catch-all error
  types belong in binaries, prototypes and one-off scripts. — `[review]`
- **GENERAL-4** Release what you acquire (connections, files, locks, subscriptions,
  temporary files) on every path, including errors. — `[review: rules:bug-reviewer]`
- **GENERAL-5** Make shared state safe under concurrent access or keep it unshared. Hold
  a lock for the shortest span, at the lowest layer, and never across a wait on
  unrelated work. — `[review: rules:bug-reviewer]`
- **GENERAL-6** Model a finite set of choices known at build time as an enum or union
  type, not as strings, booleans or packed integers. — `[review]`

## Security

- **GENERAL-7** Never build queries, shell commands, file paths or markup by
  concatenating untrusted input; use parameters and the framework's escaping.
  — `[review: rules:security-reviewer]`
- **GENERAL-8** Check authorization on the server side for every operation that reads
  or changes protected data. — `[review: rules:security-reviewer]`
- **GENERAL-9** Keep secrets out of code, committed configuration, command lines and
  logs, and out of child processes that do not need them. — `[review: rules:security-reviewer]`
- **GENERAL-10** Never deserialize or evaluate untrusted data with a mechanism that can
  run code, and reject archive entries that would land outside their destination.
  — `[review: rules:security-reviewer]`

## Dependencies

- **GENERAL-11** Adding or removing a dependency or one of its features is a human
  decision. — `[manual]`
- **GENERAL-12** No OpenSSL or RSA anywhere in the dependency tree, directly or
  transitively; pick a pure implementation (rustls and the like). — `[review]`

## Code shape

- **GENERAL-13** Put a blank line after every block statement (`if`, `for`, `while`,
  `match`/`switch`, `try`). Declare variables together at the top of their scope,
  initialized where declared, and separate logical groups with blank lines. The return
  statement or trailing expression stands alone at the bottom with a blank line above
  it, except in bodies of one or two statements. — `[review]`
- **GENERAL-14** No comments inside function bodies, fields or generated output. Allowed:
  safety notes, why an error is deliberately ignored, and bugs or odd behaviour, the
  last two at function level. — `[review]`
- **GENERAL-15** Every class, struct, enum, trait and interface has a brief doc comment.
  For a stateful UI widget, document the widget, not its state class. — `[review]`
- **GENERAL-16** When the change touches a file or function of around 400 lines or more,
  split it into cohesive modules or functions where practical, and give a feature-gated
  concern its own module instead of scattering conditions through a shared file.
  — `[review]`
- **GENERAL-17** Do not repeat logic, in tests either: extract a shared function, type
  or fixture when the same steps appear again. — `[review]`

## Testing

- **GENERAL-18** A change in behaviour comes with a test that fails without it.
  — `[manual]`
- **GENERAL-19** Tests check outcomes, not implementation details, and still test what
  their name claims after the change. — `[review]`
- **GENERAL-20** Never delete, skip or weaken a failing test, or add retries, to make a
  change pass. — `[review]`

## Compatibility

- **GENERAL-21** A change that can break users of a public API, a configuration format,
  a wire format or stored data needs a decision on versioning and migration.
  — `[manual]`

## Enforcement

Every rule, in every constitution and in a project's `AGENTS.md`, ends with exactly one
tag:

- `[review]`: checked against the diff by the default reviewer of the constitution's
  plugin, `<plugin>:reviewer`. `GENERAL-#` and `P#` rules go to `rules:reviewer`.
- `[review: <plugin>:<agent>]`: checked by that named reviewer subagent instead.
- `[manual]`: a judgment call. The default reviewer raises it as MANUAL for a human and
  never passes or fails it.

A rule is routed only to a reviewer that is installed; a rule whose reviewer is missing
is reported as not checked, never as passed.

IDs are permanent: `<PREFIX>-<n>` in a plugin's constitution, `P<n>` in a project. A new
rule takes the next number; never renumber, never reuse a removed number. Moving a rule
between sections keeps its ID. To add or change rules, use `rules:author`.

## Project rules

A project writes its rules in its root `AGENTS.md` (or a nested one, which then covers
only that directory), in the same shape:

```markdown
## Rules

- **P1** Every endpoint returns errors as RFC 9457 problem details. — `[review]`
- **P2** Schema changes ship with a reversible migration. — `[manual]`
```

Instruction files without numbered rules still count: the review reads their prose as
`[review]` rules labelled by file and topic (`AGENTS.md: typed errors`) and suggests
numbering them.
