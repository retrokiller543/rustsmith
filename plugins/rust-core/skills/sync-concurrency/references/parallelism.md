# Parallelism

## Scoped threads

Threads in a scope may borrow local data, shared or exclusively on disjoint parts. The scope joins
them all before returning, and panics if an unjoined thread panicked.

```rust
use std::thread;

pub fn scale(values: &mut [u64], factor: &u64, workers: usize) {
    let size = values.len().div_ceil(workers.max(1)).max(1);

    thread::scope(|scope| {
        for chunk in values.chunks_mut(size) {
            scope.spawn(move || {
                for value in chunk {
                    *value *= factor;
                }
            });
        }
    });
}
```

## Channels and workers

| Channel | Use |
|---|---|
| `std::sync::mpsc::sync_channel` | Bounded, one consumer |
| `std::sync::mpsc::channel` | Unbounded, one consumer; give a reason |
| `crossbeam-channel` | Many consumers, or selecting over channels |

Dropping every sender ends the receiving loop. That is the shutdown signal.

```rust
use std::sync::mpsc;
use std::thread;

pub fn sum_on_worker(values: &[u64]) -> u64 {
    let (sender, receiver) = mpsc::sync_channel(16);

    thread::scope(|scope| {
        let worker = scope.spawn(move || receiver.into_iter().sum());

        for &value in values {
            sender.send(value).expect("worker stopped receiving");
        }

        drop(sender);

        worker.join().expect("worker panicked")
    })
}
```

## Rayon

Use it for CPU work over collections. Adding it is a dependency: ask first.

```rust
use rayon::iter::{IntoParallelRefIterator, ParallelIterator};

pub fn total_length(words: &[String]) -> usize {
    words.par_iter().map(String::len).sum()
}
```

- Do not block pool threads on I/O, locks or channels; the pool can deadlock.
- Parallelism has overhead. Benchmark against the sequential version (`rust-project:benchmarking`, if installed).
- Build a separate pool for work that must not compete with the global one.
- Parallel reductions run in an unspecified order; floating-point results can differ between runs.
