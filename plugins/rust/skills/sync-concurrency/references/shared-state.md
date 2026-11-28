# Shared state

## Keep the guard small

Wrap the lock in a type that exposes operations, so callers never hold a guard.

```rust
use std::collections::HashMap;
use std::sync::Mutex;

/// Hit counts shared between threads.
#[derive(Default)]
pub struct Hits {
    counts: Mutex<HashMap<String, u64>>,
}

impl Hits {
    pub fn record(&self, key: &str) -> u64 {
        let mut counts = self.counts.lock().expect("hit counts lock poisoned");

        if let Some(count) = counts.get_mut(key) {
            *count += 1;
            return *count;
        }

        counts.insert(key.to_owned(), 1);

        1
    }
}
```

## Guard lifetime traps

A temporary guard in a `match` scrutinee lives until the end of the `match`, and one in an `if let`
condition lives through the `if` block. Locking again there deadlocks or panics. Copy the value out
first:

```rust
use std::sync::Mutex;

pub fn drain_one(queue: &Mutex<Vec<u64>>) -> Option<u64> {
    let next = queue.lock().expect("queue lock poisoned").pop();

    match next {
        Some(0) => queue.lock().expect("queue lock poisoned").pop(),
        other => other,
    }
}
```

- Bind a guard you only hold as `let _guard = ...`. `let _ = mutex.lock()` would drop it at once,
  and the compiler rejects it.
- Recursive locking deadlocks or panics. That includes a second `RwLock::read` on one thread while a
  writer waits.

## Deadlocks

- Take multiple locks in one documented order.
- Do not call out of the module while holding a lock.
- Do not wait on a channel or join a thread that needs a lock you hold.

## Read-mostly values

Swap a whole snapshot. Readers never block and never clone the data (needs `arc-swap`).

```rust
use arc_swap::ArcSwap;
use std::collections::HashMap;
use std::sync::Arc;

/// Read-mostly exchange rates, replaced as a whole.
#[derive(Default)]
pub struct Rates {
    current: ArcSwap<HashMap<String, u64>>,
}

impl Rates {
    pub fn snapshot(&self) -> Arc<HashMap<String, u64>> {
        self.current.load_full()
    }

    pub fn replace(&self, next: HashMap<String, u64>) {
        self.current.store(Arc::new(next));
    }
}
```

## Contention

Measure first. Then shorten critical sections, compute outside the lock, shard by key, or move the
state to one owning thread.

## One-time setup

```rust
use std::sync::LazyLock;

static POWERS: LazyLock<[u64; 8]> = LazyLock::new(|| std::array::from_fn(|index| 1 << index));

pub fn power(index: usize) -> Option<u64> {
    POWERS.get(index).copied()
}
```

Use `OnceLock` when the value comes from runtime input. Prefer passing state explicitly over adding a
global.
