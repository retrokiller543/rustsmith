# Atomics

Use atomics for a single independent value. When two values must change together, use a lock.

## Ordering

| Situation | Ordering |
|---|---|
| A counter nothing else depends on | `Relaxed` |
| Publish data, then raise a flag | `Release` store |
| See the flag, then read the data | `Acquire` load |
| Read-modify-write that does both | `AcqRel` |
| Several atomics that all threads must see in one order | `SeqCst` |

If you cannot explain why a weaker ordering is correct, use a lock instead.

```rust
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

/// A value published once by a writer and polled by readers.
#[derive(Default)]
pub struct Published {
    value: AtomicU64,
    ready: AtomicBool,
}

impl Published {
    pub fn publish(&self, value: u64) {
        self.value.store(value, Ordering::Relaxed);
        self.ready.store(true, Ordering::Release);
    }

    pub fn read(&self) -> Option<u64> {
        self.ready
            .load(Ordering::Acquire)
            .then(|| self.value.load(Ordering::Relaxed))
    }
}
```

This is sound only with a single `publish` call. Prefer `OnceLock`, which handles that for you.

## Rules

- Update from the current value with `fetch_add`, `fetch_max` or a `compare_exchange` loop, never
  with a separate load and store.
- Do not build your own lock or lock-free structure. Use a maintained one.
- A busy loop on a flag wastes a core; use a channel, `Condvar` or thread parking.
- Test hand-written synchronization with a model checker such as `loom` (ask before adding it) and
  with Miri where available. Passing ordinary tests proves little.
- Counters hammered by many threads suffer false sharing; pad them (`crossbeam_utils::CachePadded`)
  after measuring.
