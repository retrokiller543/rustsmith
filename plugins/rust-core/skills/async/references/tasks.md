# Tasks

## Spawning

`tokio::spawn` needs a future that is `'static` and `Send`: move owned data or an `Arc` into it. To
borrow, do not spawn; use `join!` or a stream (see `rust-core:borrowing`).

| Handle | On drop |
|---|---|
| `JoinHandle` | Detaches; the task keeps running and its result is lost |
| `AbortHandle` | Nothing |
| `JoinSet` | Aborts every task in the set |

- `abort` takes effect at the task's next `.await`. Await the handle to know it has stopped.
- A panic in a task surfaces as a `JoinError`. Check it; an ignored handle hides crashes.
- Spawned tasks do not inherit task-locals or the current tracing span. Carry them explicitly.
- `!Send` futures need `spawn_local` inside a `LocalSet`.

## A bounded set of tasks

```rust
use tokio::task::{JoinError, JoinSet};

pub async fn run_all(inputs: Vec<u64>, limit: usize) -> Result<u64, JoinError> {
    let mut tasks = JoinSet::new();
    let mut total = 0;

    for input in inputs {
        if tasks.len() >= limit
            && let Some(finished) = tasks.join_next().await
        {
            total += finished?;
        }

        tasks.spawn(async move { input * 2 });
    }

    while let Some(finished) = tasks.join_next().await {
        total += finished?;
    }

    Ok(total)
}
```

A `Semaphore` with `acquire_owned` limits tasks spawned from several places: take the permit before
spawning and move it into the task.

## Graceful shutdown

Needs `tokio-util` (feature `rt` for `TaskTracker`).

```rust
use std::time::Duration;
use tokio::time;
use tokio::time::error::Elapsed;
use tokio_util::sync::CancellationToken;
use tokio_util::task::TaskTracker;

/// Owns background workers and stops them together.
#[derive(Default)]
pub struct Workers {
    tracker: TaskTracker,
    shutdown: CancellationToken,
}

impl Workers {
    pub fn spawn(&self) {
        let shutdown = self.shutdown.child_token();

        self.tracker.spawn(async move {
            shutdown.cancelled().await;
        });
    }

    pub async fn stop(&self, grace: Duration) -> Result<(), Elapsed> {
        self.shutdown.cancel();
        self.tracker.close();

        time::timeout(grace, self.tracker.wait()).await
    }
}
```

- `TaskTracker::wait` returns only after `close` and once every task has finished.
- Trigger shutdown from `tokio::signal::ctrl_c` and, on Unix, from `SIGTERM`.
- Start no new work, let in-flight work finish and persist, and drain final output.
- Reap or kill child processes and their process groups.
- Handle lost connections and broken output pipes as expected ways to end.
- After the grace period, abort or exit, and say what was left unfinished.

## Owning task

State mutated from many places can live in one task that receives messages. No lock is needed, and
operations are serialized.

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

The task ends when every sender is dropped. Do not give the task a sender to its own bounded queue:
sending to itself can deadlock.
