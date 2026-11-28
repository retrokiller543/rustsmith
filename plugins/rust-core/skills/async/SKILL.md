---
name: async
description: Use when writing, reviewing or debugging async Rust - futures, async fn, .await, Tokio or another runtime, spawning tasks, select!, cancellation, timeouts, graceful shutdown, async channels and locks, streams, async traits or closures, Pin, "future is not Send" errors, or a stalled runtime.
---

# Async Rust

For threads, atomics and data parallelism see `rust-core:sync-concurrency`.

## Model

- A future does nothing until it is polled. Dropping it cancels it, at an `.await`.
- A task is what the runtime schedules. Futures joined inside one task are concurrent, not parallel.
- Tasks are cooperative: code between two `.await`s cannot be preempted.

## Choose the shape

| Need | Use |
|---|---|
| A fixed few futures, borrowing allowed | `join!`, `try_join!` |
| First result wins, the rest are cancelled | `select!` |
| Many similar operations with a limit, results in order | `StreamExt::buffered` |
| The same, results as they finish | `StreamExt::buffer_unordered` |
| A changing set of futures inside one task | `FuturesUnordered` |
| Independent work that may run in parallel | `JoinSet` |
| Background tasks that must shut down cleanly | `TaskTracker` with `CancellationToken` |
| A blocking call | `spawn_blocking` |
| Heavy CPU work | a thread pool such as rayon, answering over a `oneshot` |

Prefer the options near the top: they borrow local data and cannot outlive their caller.

```rust
use futures::future;
use std::io;

async fn size_of(name: &str) -> Result<usize, io::Error> {
    Ok(name.len())
}

pub async fn total_size(names: &[String]) -> Result<usize, io::Error> {
    let lookups = names.iter().map(|name| size_of(name));
    let sizes = future::try_join_all(lookups).await?;

    Ok(sizes.into_iter().sum())
}
```

`try_join_all` has no concurrency limit. Use a buffered stream when the input can be large.

## Rules

- Never block a runtime thread: no `std::thread::sleep`, blocking I/O, long lock waits or long
  computation between `.await`s.
- Every spawned task has an owner that observes its result and its panic. Dropping a `JoinHandle`
  detaches the task.
- Know whether each `select!` branch is cancel safe.
- Channels are bounded unless there is a stated reason.
- Never hold a blocking lock guard across an `.await`.
- One layer owns each timeout.
- Shutdown is explicit: signal, stop accepting work, drain, and bound the wait.
- Attach tracing spans with `.instrument(span)`. A `span.enter()` guard held across `.await` records
  the wrong span.
- Never call `block_on` from inside a runtime.
- Libraries stay runtime-agnostic where practical and confine Tokio to binaries and tests.

## References

| Task | File |
|---|---|
| Spawning, ownership of tasks, limits, shutdown, actors | [references/tasks.md](references/tasks.md) |
| Cancellation safety, `select!`, timeouts, cleanup | [references/cancellation.md](references/cancellation.md) |
| Channels, backpressure, shared state, locks | [references/communication.md](references/communication.md) |
| Async traits and closures, `Send` errors, `Pin`, streams | [references/traits-and-pin.md](references/traits-and-pin.md) |
| Blocking work, runtime setup, hangs and starvation | [references/runtime.md](references/runtime.md) |

Testing with paused time: `rust-core:testing`. Sharing borrowed data: `rust-core:borrowing`.
