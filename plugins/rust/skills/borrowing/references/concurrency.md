# Sharing borrowed data concurrently

The question is whether the work can outlive the data. If it cannot, borrow; no `Arc` or clone is
needed.

| Work | Borrows allowed | Tool |
|---|---|---|
| `thread::spawn` | No | Move owned data or `Arc` |
| `thread::scope` | Yes | Scoped threads |
| rayon `par_iter`, `join`, `scope` | Yes | Rayon |
| `tokio::spawn`, `spawn_blocking` | No | Move owned data or `Arc` |
| `join!`, `select!`, `try_join_all`, borrowing streams | Yes | Same-task concurrency |

## Threads

```rust
use std::thread;

pub fn longest_and_total(lines: &[String]) -> (usize, usize) {
    thread::scope(|scope| {
        let longest = scope.spawn(|| lines.iter().map(String::len).max().unwrap_or(0));
        let total = lines.iter().map(String::len).sum();

        (longest.join().expect("length worker panicked"), total)
    })
}
```

## Futures

Futures polled in the current task may borrow freely. They run concurrently on one thread at a time.

```rust
async fn count(lines: &[String]) -> usize {
    lines.len()
}

async fn first(lines: &[String]) -> Option<&str> {
    lines.first().map(String::as_str)
}

pub async fn summary(lines: &[String]) -> (usize, Option<&str>) {
    tokio::join!(count(lines), first(lines))
}
```

There is no sound scoped spawn for async tasks: a future can be leaked without running its
destructor, so nothing can guarantee the task ends before the borrow does. Do not use `unsafe` or a
crate that claims otherwise without understanding its safety contract. Instead:

- keep the work in the current task, or
- move owned data in and get it back from the task's result, or
- share an `Arc` made once at the boundary, not cloned data per task.

```rust
use std::sync::Arc;
use tokio::task::{JoinError, JoinSet};

pub async fn lengths(lines: Arc<[String]>) -> Result<usize, JoinError> {
    let mut tasks = JoinSet::new();

    for index in 0..lines.len() {
        let lines = Arc::clone(&lines);

        tasks.spawn(async move { lines[index].len() });
    }

    let mut total = 0;

    while let Some(length) = tasks.join_next().await {
        total += length?;
    }

    Ok(total)
}
```
