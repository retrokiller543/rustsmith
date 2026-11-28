# Traits, closures, Pin and streams

## Async functions in traits

`async fn` in a trait is stable, but callers cannot require its future to be `Send`, and the trait
is not dyn compatible. For a public trait used with spawning, state the bound and still implement
with `async fn`:

```rust
use std::convert::Infallible;

/// A source that can be refreshed in the background.
pub trait Refresh {
    type Error;

    fn refresh(&self) -> impl Future<Output = Result<(), Self::Error>> + Send;
}

/// A source with nothing to refresh.
pub struct Fixed;

impl Refresh for Fixed {
    type Error = Infallible;

    async fn refresh(&self) -> Result<(), Self::Error> {
        Ok(())
    }
}
```

When `dyn` is required, return a boxed future (or use the `async-trait` crate, after asking):

```rust
use std::pin::Pin;

/// A future that can be named and stored.
pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// An object-safe asynchronous check.
pub trait Check: Send + Sync {
    fn check<'a>(&'a self, input: &'a str) -> BoxFuture<'a, bool>;
}

/// Accepts any input that is not empty.
pub struct NotEmpty;

impl Check for NotEmpty {
    fn check<'a>(&'a self, input: &'a str) -> BoxFuture<'a, bool> {
        Box::pin(async move { !input.is_empty() })
    }
}
```

## Async closures

Take `impl AsyncFn(..)`, `AsyncFnMut` or `AsyncFnOnce` rather than a closure returning a generic
future. Async closures can borrow from their captures. Requiring the returned future to be `Send`
through these traits is limited; where you must, use `F: Fn(..) -> Fut, Fut: Future + Send`.

```rust
pub async fn retry<E>(
    attempts: usize,
    operation: impl AsyncFn() -> Result<(), E>,
) -> Result<(), E> {
    let mut result = operation().await;

    for _ in 1..attempts {
        if result.is_ok() {
            break;
        }

        result = operation().await;
    }

    result
}
```

## "future is not Send"

Something that is not `Send` is alive across an `.await`: a lock guard, an `Rc`, a `RefCell` borrow,
a raw pointer or a `span.enter()` guard. End its scope in a block before the `.await`; calling
`drop` is not always enough for the compiler. Do not reach for `unsafe impl Send`.

## Pin

| Need | Use |
|---|---|
| Poll a future by reference, local | `std::pin::pin!` |
| Store or return a future of unknown type | `Box::pin` |
| Recursive async function | `Box::pin` on the recursive call |
| Very large future (see `clippy::large_futures`) | `Box::pin` |
| Project into a pinned field | `pin-project-lite`, not handwritten unsafe |

When implementing `Future` by hand, never return `Pending` without arranging a wake-up, and store
the latest waker on every poll.

## Streams

```rust
use futures::stream;
use futures::stream::StreamExt;

pub async fn sum_doubled(values: Vec<u64>) -> u64 {
    let mut doubled = stream::iter(values)
        .map(|value| async move { value * 2 })
        .buffer_unordered(4);
    let mut total = 0;

    while let Some(value) = doubled.next().await {
        total += value;
    }

    total
}
```

- `buffered` and `buffer_unordered` only progress while the stream is polled. Awaiting something slow
  in the loop body stalls the in-flight futures.
- There is no stable async iterator syntax; write streams with combinators or a channel.

## Libraries

Use `futures` traits and combinators in library code where practical. Let the caller pick the
runtime and spawn.
