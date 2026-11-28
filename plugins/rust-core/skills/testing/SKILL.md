---
name: testing
description: Use when writing, changing, organizing, running or debugging Rust tests, including unit, integration, doctest, compile-fail (trybuild), snapshot (insta), container-backed, async-time or flaky tests, and nextest configuration.
---

# Testing Rust

## Running

```bash
cargo nextest run --workspace --all-features
cargo test --workspace --all-features --doc
```

- Use nextest, not plain `cargo test`; it runs each test in its own process. It skips doctests, so
  run those separately.
- No retries. A flaky test stays visible until fixed.
- Follow the repository's recipes (`just test`, aliases) when they exist.
- Run what the change can affect while iterating, the full gate before pushing. Ask first if a run
  would be very long.
- Report real results: counts, skips and what was not verified. "Compiles" is not "verified at
  runtime".

## Layout

- Unit tests: `#[cfg(test)] mod tests;` in the module, body in `<module>/tests.rs` starting with
  `use super::*;`. No inline `mod tests { ... }`.
- Past roughly 400 lines, split into `<module>/tests/mod.rs` (shared fixtures) and
  `<module>/tests/<topic>.rs`.
- Integration tests in `tests/`, snapshots in `tests/snapshots/`, compile-fail cases in
  `tests/ui/`.
- Test modules may use `#![allow(dead_code)]`; do not contort production code for test fixtures.

## Data and services

Always test against one of these:

- **Mocked data** in exactly the real format, with personal data and secrets stripped.
- **Real services** started with testcontainers.

## Writing a test

1. Create the test data, with guaranteed setup variables declared first.
2. Set up dependencies and the subject.
3. Exercise it and verify, grouped by behaviour.

- Assert basic conditions before deriving values with `expect` or indexing, so a failure names the
  real cause.
- `expect("what was expected")` over `unwrap()`.
- Prefer table-driven cases and shared helpers; use an internal `macro_rules!` when a function
  cannot express the repetition. Repeated scaffolding is a defect.
- A regression test must fail without the fix and pass with it. Check both.
- Cover both sides of every guard. A dataset where every value is absent leaves the other branch
  untested.

## Traps

| Trap | Do this |
|---|---|
| Tests change `HOME` and break rustup and cargo | Inject paths, or use a dedicated override variable |
| A library test passes but the binary fails | Features are unified per build: test in the crate that builds the binary |
| Feature-gated tests never compile, then rot | Run each supported feature combination |
| Import unused when a test is feature-disabled | Put the `use` inside that test |
| Excluded workspaces miss renamed APIs | Check them separately after public API changes |
| Timing tests sleep for real | Pause Tokio time |
| Tests depend on a shared environment | Use mocked data or testcontainers |

## Paused time

Needs Tokio's `test-util` feature.

```rust
use std::time::Duration;
use tokio::time;
use tokio::time::Instant;

#[tokio::test(start_paused = true)]
async fn waits_out_the_grace_period() {
    let started = Instant::now();

    time::sleep(Duration::from_secs(60)).await;

    assert!(started.elapsed() >= Duration::from_secs(60));
}
```

## References

| Task | File |
|---|---|
| Compile-fail, snapshot and pinned-digest tests | [references/ui-and-snapshots.md](references/ui-and-snapshots.md) |
| Mocked data, containers, nextest config, shared contract tests | [references/integration.md](references/integration.md) |
