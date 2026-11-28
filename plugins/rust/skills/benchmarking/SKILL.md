---
name: benchmarking
description: Use when writing, running or interpreting Rust benchmarks, profiling or optimizing Rust performance, using Criterion, comparing baselines, or measuring allocations.
---

# Benchmarking Rust

## Before running

- Ask before running any timing benchmark: state the exact command and why. Runs are long and load
  the machine.
- Run on a quiet machine, one benchmark run at a time, with no other builds, IDE indexing or agents
  working. Load makes ratios misleading.
- Compiling is always fine: `cargo bench --no-run`.
- Deterministic measurements (allocation counts, byte sizes) can run at any time.

## Setup

Use Criterion with Rust-only harnesses; no external load tools or scripts.

```toml
[dev-dependencies]
criterion = "0.5"

[[bench]]
name = "parse"
harness = false
```

```rust,bench
use criterion::{Criterion, criterion_group, criterion_main};
use std::hint::black_box;

fn parse(criterion: &mut Criterion) {
    let input = "42".repeat(8);

    criterion.bench_function("parse", |bencher| {
        bencher.iter(|| black_box(&input).parse::<u64>())
    });
}

criterion_group!(benches, parse);
criterion_main!(benches);
```

## Baselines

`cargo clean` deletes `target/criterion`. Keep data outside `target/`, in an ignored directory:

```bash
CRITERION_HOME="$PWD/benchmarks/criterion" cargo bench -- --save-baseline before
CRITERION_HOME="$PWD/benchmarks/criterion" cargo bench -- --baseline before
```

Set `CRITERION_HOME` on every direct run, or put it in a recipe.

## Structure

- Run load scenarios in-process: a loopback server on its own thread with a Rust client.
- Isolate libraries with process-global state in separate bench binaries, keeping group names
  comparable.
- If benchmarks live in a workspace of their own, normal Clippy and test runs never compile them.
  Run `cargo check --all-targets --locked` there after public API changes.

## Interpreting

- Know the floor. Compare against a primitive such as an `Arc` clone and drop; a few nanoseconds
  between runs is noise.
- Report the machine, command, baseline and spread, not only the speed-up.

## Optimizing

- Write it sensibly first, then measure before optimizing.
- Usual wins: remove clones on hot paths (borrow, or share an `ArcSwap` snapshot instead of deep
  cloning a table), cache by shape rather than by value with a bound, plan lookups once, and avoid
  per-call allocations.
- Lock in allocation wins with an allocation-count test.
