---
name: sync-concurrency
description: Use when writing, reviewing or debugging threaded synchronous Rust - std::thread, scoped threads, Mutex, RwLock, Condvar, atomics, memory ordering, channels, rayon, Send or Sync errors, lazy statics, deadlocks, data contention or parallel performance.
---

# Synchronous concurrency

For futures, tasks and runtimes see `rust-core:async`.

## Choose the weakest tool that works

1. Single ownership, or disjoint borrows handed to scoped threads.
2. Channels, or a thread that owns the state.
3. Atomics for counters and flags.
4. A snapshot swap (`ArcSwap`) for read-mostly values.
5. A lock: `Mutex`, or `RwLock` only when reads clearly dominate.

| Need | Use |
|---|---|
| Parallel work that borrows local data | `std::thread::scope` |
| Data parallelism over collections | rayon |
| Long-lived worker | `thread::Builder` with a name, a channel, and a join |
| Initialize once | `LazyLock`, `OnceLock` |
| Per-thread state | `thread_local!` |
| Wait for a condition | `Condvar::wait_while`, or a channel |

## Rules

- Join every thread you start, and handle its panic.
- Hold a lock for the shortest time, and never while calling a callback or doing I/O you do not
  need to serialize.
- When two locks are needed, always take them in the same order. Prefer one lock.
- Never reach inside a poisoned mutex.
- Do not add `parking_lot` or another lock crate without a stated reason.
- Single-thread interior mutability (`Cell`, `RefCell`) never crosses threads.
- Add synchronization for real sharing only.
- Do not write `unsafe impl Send` or `Sync` to silence an error.
- Size pools from `std::thread::available_parallelism`, and measure before adding threads.

## References

| Task | File |
|---|---|
| Locks, guards, deadlocks, snapshots, one-time setup | [references/shared-state.md](references/shared-state.md) |
| Atomics and memory ordering | [references/atomics.md](references/atomics.md) |
| Scoped threads, channels, worker pools, rayon | [references/parallelism.md](references/parallelism.md) |
