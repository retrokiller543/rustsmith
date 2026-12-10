---
name: rust
description: Use when reading, writing, editing, reviewing, debugging or designing any Rust code, including small changes to .rs files, crate APIs, error types, dependencies and Cargo manifests. Load before the first Rust edit.
---

# Rust

## Precedence

1. The repository's own instructions: `CLAUDE.md`, `AGENTS.md`, a style document, workspace lints.
2. The house rules in these skills and their references.
3. The [Google Rust Style Guide](https://google.github.io/styleguide/rustguide.html): the base rules, wherever those say nothing else.
4. rustfmt and the Rust API Guidelines.

API design rules bind library code. In application code they are strong recommendations: favour the
simple, direct form and avoid premature generalization.

Code that already breaks a rule is not a finding unless your change touches it. When you touch it,
fix it if the fix is low-risk and verifiable. Otherwise note a concrete follow-up.

## Before editing

- Read the repository instructions and the relevant `Cargo.toml` files.
- Locate symbols and their usages before assuming a type or API. Use a code index or language server
  when the repository provides one.
- Check impact before changing a public signature or behaviour.

## Core rules

The numbered, reviewable form of these rules is `rust-core:constitution` (`RUST-#`), which
`workflow:review` checks through `rust-core:reviewer`. Cite rules by that ID. This section and the
references explain them.

### Layout and comments

- Blank line after every block statement (`if`, `for`, `match`, `while`, `loop`, block closures).
- Declare variables together at the top of their scope, initialized where declared.
- Blank lines between logical groups. The final return or trailing expression stands alone with a
  blank line above it, except in bodies of one or two statements.
- No `//` comments in function bodies, struct fields, enum variants or macro output. Exceptions:
  `SAFETY:` notes, why an error is deliberately ignored, and bugs or odd behaviour (the last two at
  function level).
- Every struct, enum and trait has a brief `///` doc. Crate roots and modules use `//!`.

### Modules and imports

- Non-leaf modules hold only `mod` declarations, re-exports and a little glue.
- One `use` statement imports from one module: `use std::sync::{Arc, Mutex};` is fine,
  `use std::{any::Any, sync::Arc};` is not.
- Tests live in `<module>/tests.rs`, declared with `#[cfg(test)] mod tests;`.
- Around 400 lines is a strong signal to split a file.

### Ownership and types

- Borrow or move first. Every `.clone()` needs a reason; cloning `Arc` or `Rc` is exempt.
- Prefer unique ownership and borrowing over `Rc` and `Arc`. Use them when the alternative would be
  unreasonably complex.
- Accept `&str`, `&[T]`, `&T`, `Option<&T>`, never `&String`, `&Vec<T>`, `&Box<T>`, `&Option<T>`.
- Model every finite, compile-time-known set of choices as an enum.
- Use a newtype when a value has its own meaning, API or risk of being confused with another.
- Prefer generics or `impl Trait` over `Box<dyn Trait>`.

### Errors

- Libraries return typed errors (`thiserror`, or a hand-written type in small crates). `anyhow`
  belongs in binaries and prototypes.
- Panic only for bugs and violated invariants. Prefer `match`, `if let` and `let ... else`; when a
  panic is required, `expect("what was expected")`.

### Safety and dependencies

- No `unsafe` unless no safe implementation exists. Isolate it and give every block a `SAFETY:`
  note.
- Never add a dependency without asking first. Name the crate and why, then wait for the answer.
  Once approved, `cargo deny check` must pass.
- Stable Rust only.

## Before calling it done

Use the repository's own gate commands when it defines them. Otherwise:

```bash
cargo fmt --all
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --all-features -- -D warnings
cargo nextest run --workspace --all-features
cargo test --workspace --all-features --doc
cargo deny check
```

- Run Clippy workspace-wide. Per-crate runs miss lints.
- When features are mutually exclusive, replace `--all-features` with each valid combination.
- Report the actual results, including anything you skipped. CI is a second check, not a substitute
  for the local gates.
- Stage files by explicit path and check `git status` before committing.
- Ask the user to run servers and other long-running binaries.

## References

Read the file that matches the task:

| Task | File |
|---|---|
| Formatting, comments, docs, implementation habits | [references/style.md](references/style.md) |
| Module layout, imports, naming, public API surface | [references/api-design.md](references/api-design.md) |
| Error types, panics, failure behaviour | [references/errors.md](references/errors.md) |
| `io::Error`-style errors with a kind | [references/error-kinds.md](references/error-kinds.md) |
| Errors printed to end users, miette | [references/diagnostics.md](references/diagnostics.md) |
| Type and architecture patterns | [references/patterns.md](references/patterns.md) |
| Adding dependencies, cargo-deny, TLS setup, `unsafe` | [references/safety-and-dependencies.md](references/safety-and-dependencies.md) |
| Trait impls, coherence, orphan rules, dyn compatibility | [references/traits-and-coherence.md](references/traits-and-coherence.md) |
| CLI, config, logging, secrets, child processes | [references/applications.md](references/applications.md) |

## Related skills

Also load each skill the task touches:

| Task involves | Skill |
|---|---|
| `async`, `.await`, Tokio, futures, cancellation | `rust-core:async` |
| Threads, locks, atomics, channels, rayon | `rust-core:sync-concurrency` |
| Lifetimes, borrow errors, removing clones, zero-copy | `rust-core:borrowing` |
| Writing or running tests | `rust-core:testing` |

These come from optional plugins and exist only when installed. Do not install one without asking.

| Task involves | Skill |
|---|---|
| serde, data formats, wire compatibility, decimals | `rust-serialization:serialization` |
| Macros | `rust-macros:proc-macros` |
| Workspaces, features, build scripts | `rust-project:workspace` |
| Benchmarks, profiling | `rust-project:benchmarking` |
| Releasing, CI, packaging | `rust-project:release` |
| WebAssembly, wasm-bindgen, `wasm32` targets | `rust-ffi:wasm` |
| Calls to or from other languages | `rust-ffi:ffi` |
