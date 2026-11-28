# Communication and shared state

## Channels

| Channel | Shape | Watch out for |
|---|---|---|
| `mpsc` | Many senders, one receiver, queued | Full queue makes senders wait |
| `oneshot` | One reply | Receiver may be gone |
| `broadcast` | Every receiver gets every message | Slow receivers get `Lagged` and lose messages |
| `watch` | Latest value only | Intermediate values are skipped |
| `Notify` | Wake-up with no data | Register interest before checking the condition |
| `Semaphore` | Permits | Closing it fails waiters |

## Backpressure

- A bounded channel slows producers to the consumer's pace. An unbounded one turns overload into
  memory growth.
- Two tasks that send to each other over full bounded channels deadlock. Keep the flow one-way, use
  `try_send` on one side, or use `oneshot` replies.
- Treat a closed channel as shutdown, not as a bug to panic on.

## Shared state

Try ownership, then an owning task (see [tasks.md](tasks.md)), then atomics or a snapshot swap, and
a lock last.

| Lock | Use when |
|---|---|
| `std::sync::Mutex` | Short critical section with no `.await` inside (the usual case) |
| `tokio::sync::Mutex` | The guard truly must live across an `.await` |

End the guard's life before awaiting:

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

- Enable `clippy::await_holding_lock`.
- An async mutex held across slow I/O serializes everything behind it. Consider an owning task.
- For one-time async initialization use `tokio::sync::OnceCell`.
- Do not hold any lock while calling a waker or a user callback.
