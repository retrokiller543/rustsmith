---
name: constitution
description: The numbered Rust rules (RUST-#) for crates and binaries - docs, modules and imports, ownership and types, errors and panics, async, unsafe code, dependencies and toolchain, public API, and application concerns (configuration, CLI, logging, secrets). Load before writing, changing or reviewing Rust code or Cargo manifests, and whenever a RUST- rule ID comes up. Applies in addition to the general constitution (rules:constitution) when that is installed.
---

# Rust constitution

Rules for Rust code. When `rules:constitution` is installed, load it too: its `GENERAL-#`
rules apply as well (layout, comments and type docs among them), and its Enforcement
section defines the tags. `rust-core:rust` and its references hold the detail and
examples behind these rules; load it when you write Rust.

Formatting, Clippy lints, `cargo deny` and the test run are checked by tools, not by
these rules. Code that already breaks a rule is a finding only where the change touches
it.

## Docs

- **RUST-1** Crate roots and modules carry a `//!` doc, and every `unsafe` block or
  `unsafe impl` has a `// SAFETY:` note directly above it. — `[review]`

## Modules and imports

- **RUST-2** Non-leaf modules hold only `mod` declarations, re-exports and a little glue;
  implementation lives in leaf modules. Prefer directory modules over mixing `foo.rs`
  with `foo/*.rs`; the exception is `foo.rs` plus `foo/tests.rs`. — `[review]`
- **RUST-3** Tests live in `<module>/tests.rs`, declared with `#[cfg(test)] mod tests;`,
  never as an inline `mod tests { … }` in a non-test file. — `[review]`
- **RUST-4** One `use` statement imports from one module. Glob imports only for
  `use super::*` in tests, `use Enum::*` in enum-focused code, and `pub use sub::*` in
  non-leaf modules. — `[review]`

## Ownership and types

- **RUST-5** Borrow or move before cloning; every `.clone()` needs a reason, and cloning an
  `Arc` or `Rc` is exempt. Prefer unique ownership and borrowing over `Rc` and `Arc`
  unless the alternative is unreasonably complex. — `[review]`
- **RUST-6** Accept `&str`, `&[T]`, `&T` and `Option<&T>`, never `&String`, `&Vec<T>`,
  `&Box<T>` or `&Option<T>`. — `[review]`
- **RUST-7** Use a newtype for a value with its own meaning or risk of being confused
  with another, and an enum instead of a `bool` parameter when the call site would be
  unclear. — `[review]`
- **RUST-8** Prefer generics or `impl Trait` over `Box<dyn Trait>`. — `[review]`

## Errors and panics

- **RUST-9** Libraries return typed errors (`thiserror`, or a hand-written type in small
  crates); `anyhow` belongs in binaries and prototypes. Keep a wrapped error as a source
  rather than flattening it to a `String`, and give distinct outcomes distinct variants.
  — `[review]`
- **RUST-10** Panic only for bugs and violated invariants. Prefer `match`, `if let` and
  `let … else`; when a panic is required, including in tests, use
  `expect("what was expected")` rather than `unwrap()`. — `[review]`
- **RUST-11** Do not call `catch_unwind` in first-party code, and never reach inside a
  poisoned mutex. — `[review]`

## Async

- **RUST-12** Never hold a blocking lock guard across `.await`, and never block an async
  task: move blocking work to `spawn_blocking` or a thread. — `[review]`

## Unsafe code, dependencies and toolchain

- **RUST-13** No `unsafe` unless no safe implementation exists. Keep it behind a small safe
  abstraction away from business logic, and justify why no safe form works (with
  benchmarks when the reason is speed). — `[review]`
- **RUST-14** Widening the `cargo deny` policy (a new licence, an ignored advisory, an
  extra source) and changing the toolchain are decided by a human. Stable Rust only.
  — `[manual]`

## Public API

- **RUST-15** In libraries, public enums are `#[non_exhaustive]`, and results that must
  not be ignored, error types and lazy computations are `#[must_use]`. — `[review]`
- **RUST-16** Libraries do not take over `main`, global state or the choice of async
  runtime, and keep a direct builder or manual path beside every macro or convention.
  — `[review]`

## Applications

- **RUST-17** Parse configuration into typed structs with closed enums for keys that need
  matching code, so an unknown value fails at load. Rely on the configured default
  instead of repeating it where it is used, and make a reload transactional: validate,
  then swap, keeping the old values on any failure. — `[review]`
- **RUST-18** Use clap's derive API for the whole CLI. Default logging to `info` when the
  environment sets no filter, and have libraries log with an explicit `target:`.
  — `[review]`
- **RUST-19** Never log personal data or tokens, and do not run an executable merely
  because a search found it. — `[review: rules:security-reviewer]`
