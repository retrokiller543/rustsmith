# Async, locks and tasks

## Choose the weakest tool that works

1. Single ownership, or split read and write halves.
2. A channel, or a message to a task that owns the state.
3. Atomics for counters and flags.
4. A snapshot swap (`ArcSwap`) for read-mostly values.
5. A lock: `Mutex`, or `RwLock` only when reads clearly dominate.

Single-thread interior mutability (`Cell`, `RefCell`) never crosses threads. Do not add
`parking_lot` or another lock crate without a stated reason. Add synchronization for real sharing,
not to make synchronous code look async.

### Owning task

```rust
use tokio::sync::mpsc;
use tokio::sync::oneshot;

/// Requests served by the counter task.
pub enum Command {
    Add(u64),
    Read(oneshot::Sender<u64>),
}

// A failed reply means the caller stopped waiting, which is not an error for this task.
pub async fn run(mut commands: mpsc::Receiver<Command>) {
    let mut total = 0;

    while let Some(command) = commands.recv().await {
        match command {
            Command::Add(amount) => total += amount,
            Command::Read(reply) => {
                let _ = reply.send(total);
            }
        }
    }
}
```

### Snapshot swap

Readers take a cheap reference-counted snapshot instead of cloning the data or blocking writers.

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

## Locks and `.await`

Use `std::sync` locks unless a guard must live across an `.await`; only then use `tokio::sync`.
End the guard's life before awaiting.

```rust
use std::mem;
use std::sync::Mutex;
use tokio::sync::mpsc;
use tokio::sync::mpsc::error::SendError;

pub async fn flush(
    queue: &Mutex<Vec<String>>,
    sink: &mpsc::Sender<Vec<String>>,
) -> Result<(), SendError<Vec<String>>> {
    let batch = mem::take(&mut *queue.lock().expect("queue lock poisoned"));

    sink.send(batch).await
}
```

Do not hold a lock while calling a waker or a user callback.

## Tasks

- Dropping a Tokio `JoinHandle` detaches the task; it keeps running.
- Aborting a `spawn_blocking` task does not stop work that has started.
- `tokio::spawn` starts without the caller's task-locals and current span. Carry them explicitly,
  or use the project's context-propagating spawn helper.
- Spawned futures must be `'static`. To run borrowing futures concurrently, use `join!` or
  `futures::future::join_all`; for parallel borrowing, use thread scopes.

## Cancellation and shutdown

- Cancel cooperatively: start no new work, let in-flight work finish and persist its result, then
  report cancellation.
- Bound shutdown with a timeout, drain final output, and reap or kill child process groups.
- Handle lost connections and broken output pipes.
- Close sinks on every exit path.
- Let one layer own timeouts. Inner layers do not add competing ones.

## Library design

- Keep a library executor-agnostic when practical: use `futures` combinators and confine Tokio to
  binaries and tests.
- In traits, declare `fn ... -> impl Future<Output = ...> + Send` and implement with `async fn`.
  Such traits are not dyn-compatible; return boxed futures where `dyn` is required.
