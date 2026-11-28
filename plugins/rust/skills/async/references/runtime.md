# Runtime behaviour

## Blocking work

| Work | Run it on |
|---|---|
| Blocking file or library call | `spawn_blocking` |
| CPU-heavy computation | A dedicated pool (rayon), replying over `oneshot` |
| A loop that never returns | A dedicated `std::thread` |

```rust
use tokio::sync::oneshot;
use tokio::sync::oneshot::error::RecvError;

// A failed send means the caller was cancelled, so the result is no longer wanted.
pub async fn checksum(data: Vec<u8>) -> Result<u64, RecvError> {
    let (reply, result) = oneshot::channel();

    rayon::spawn(move || {
        let total = data.iter().map(|&byte| u64::from(byte)).sum();
        let _ = reply.send(total);
    });

    result.await
}
```

- Aborting a `spawn_blocking` task does not stop work that has started. Give long jobs a flag to
  check.
- The blocking pool is large (512 threads by default), so it does not limit CPU work. Bound it.
- Dropping the runtime waits for running blocking tasks; `shutdown_timeout` bounds that.

## Setup

- `#[tokio::main]` is multi-threaded by default. `flavor = "current_thread"` suits CLIs and tests.
- Create one runtime. From synchronous code inside `spawn_blocking`, use `Handle::block_on`.
- `block_in_place` works only on the multi-thread runtime and stalls other futures in the same task.

## Hangs and slowness

| Symptom | Look for |
|---|---|
| Everything stalls | Blocking call or long computation on a worker |
| One task never finishes | Lock held across `.await`, bounded channel cycle, `Notified` registered too late |
| Work never starts | A future that was created and not awaited or spawned |
| Throughput flat as load rises | One mutex or one owning task serializing work |
| Other futures starve | A loop that is always ready; add `tokio::task::yield_now` |
| Shutdown hangs | A sender still alive, or a task ignoring cancellation |

`tokio-console` shows task states; it needs a build with `tokio_unstable`, so ask before enabling it.

## Lints worth enabling

`clippy::await_holding_lock`, `clippy::await_holding_refcell_ref`, `clippy::large_futures`,
`clippy::unused_async`.
