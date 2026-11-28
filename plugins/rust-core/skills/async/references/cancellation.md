# Cancellation

Dropping a future cancels it at whichever `.await` it is suspended on. `select!`, `timeout`,
`abort` and a disconnected caller all do this. Code after that `.await` never runs.

## Cancel safety

A future is cancel safe when dropping it before completion and creating it again loses nothing.
From Tokio's documentation (check it for anything not listed):

| Cancel safe | Not cancel safe |
|---|---|
| `mpsc`, `broadcast` `recv`; `watch` `changed` | `read_exact`, `read_to_end`, `read_to_string` |
| `TcpListener::accept`, Unix `Signal::recv` | `write_all` |
| `AsyncReadExt::read`, `AsyncWriteExt::write` | `Mutex::lock`, `RwLock::read`/`write`, `Semaphore::acquire`, `Notify::notified` (lose queue position) |
| `StreamExt::next` | Your own function that holds progress across an `.await` |

For your own functions, look at each `.await` and ask what is lost if execution stops there.

## `select!` in a loop

A branch's future is recreated on every iteration. To keep one running across iterations, create it
outside the loop, pin it, and poll it by reference.

```rust
use std::pin::pin;
use std::time::Duration;
use tokio::sync::mpsc;
use tokio::time;

pub async fn collect_until(mut items: mpsc::Receiver<u64>, window: Duration) -> Vec<u64> {
    let mut batch = Vec::new();
    let mut deadline = pin!(time::sleep(window));

    loop {
        tokio::select! {
            () = &mut deadline => break,
            item = items.recv() => match item {
                Some(item) => batch.push(item),
                None => break,
            },
        }
    }

    batch
}
```

- Branches are polled in random order. Use `biased;` only for a deliberate priority, and make sure
  a busy branch cannot starve the rest.
- All branches run in one task: a handler body that awaits slowly stops the others.

## Do not lose the message

`send(value)` drops the value if cancelled. Reserve capacity first; the send itself cannot be
cancelled.

```rust
use std::collections::VecDeque;
use tokio::sync::mpsc;
use tokio::sync::mpsc::error::SendError;

pub async fn publish(
    sink: &mpsc::Sender<String>,
    queue: &mut VecDeque<String>,
) -> Result<(), SendError<()>> {
    while !queue.is_empty() {
        let permit = sink.reserve().await?;

        if let Some(message) = queue.pop_front() {
            permit.send(message);
        }
    }

    Ok(())
}
```

## Keeping an operation whole

- Make related state changes between two `.await`s, not across one.
- Spawn a section that must finish, and await its handle: cancelling the caller then leaves it
  running.
- Persist the result of in-flight work before reporting cancellation.
- Cancel cooperatively with a `CancellationToken` when work needs to clean up.

## Cleanup

There is no async `Drop`. Offer an explicit `async fn close(self)` for work that must await, and let
`Drop` do only the synchronous fallback. Close sinks on every exit path, including errors.

## Timeouts

`tokio::time::timeout` drops the inner future, so the same cancel-safety questions apply. Let one
layer own the deadline; stacked inner timeouts make behaviour unpredictable.
