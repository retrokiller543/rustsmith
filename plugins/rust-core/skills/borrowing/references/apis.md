# Borrowing in APIs

## Return the source's lifetime

Elision ties an output to `&self`. When the result really borrows from data the type only points at,
say so; callers can then keep it after the reader is gone.

```rust
/// Splits a borrowed line into words.
pub struct Words<'input> {
    rest: &'input str,
}

impl<'input> Words<'input> {
    pub fn new(line: &'input str) -> Self {
        Self { rest: line }
    }

    pub fn next_word(&mut self) -> Option<&'input str> {
        let trimmed = self.rest.trim_start();
        let end = trimmed.find(char::is_whitespace).unwrap_or(trimmed.len());
        let (word, rest) = trimmed.split_at(end);

        self.rest = rest;

        (!word.is_empty()).then_some(word)
    }
}
```

With `-> Option<&str>` instead, holding one word would block the next call.

## Allocate only when needed

```rust
use std::borrow::Cow;

pub fn normalize(name: &str) -> Cow<'_, str> {
    if name.contains('\t') {
        return Cow::Owned(name.replace('\t', " "));
    }

    Cow::Borrowed(name)
}
```

Callers read it as `&str` and call `into_owned` only if they keep it.

## Lookups without allocating

`HashMap<String, V>` and `BTreeMap<String, V>` accept `&str` for `get`, `contains_key` and `remove`.
`entry` needs an owned key, so look up first when hits are common:

```rust
use std::collections::HashMap;

pub fn intern(ids: &mut HashMap<String, usize>, name: &str) -> usize {
    if let Some(&id) = ids.get(name) {
        return id;
    }

    let id = ids.len();

    ids.insert(name.to_owned(), id);

    id
}
```

Copying the value out (`Some(&id)`) also ends the borrow before the insert. The borrow checker
rejects returning a *reference* from that first branch and then mutating; look up again after
inserting instead.

## Returning iterators

In edition 2024 an `impl Trait` return type captures every lifetime in scope. Restrict it with
`use<..>` when the result does not borrow an argument:

```rust
pub fn matching<'items>(
    items: &'items [String],
    prefix: &str,
) -> impl Iterator<Item = &'items str> {
    let prefix = prefix.to_owned();

    items
        .iter()
        .map(String::as_str)
        .filter(move |item| item.starts_with(&prefix))
}

pub fn indices<T>(items: &[T]) -> impl Iterator<Item = usize> + use<T> {
    0..items.len()
}
```

`matching` captures both lifetimes, so the unneeded `prefix` borrow still limits the caller despite
the copy. Add `+ use<'items>` to release it:

```rust
pub fn matching_released<'items>(
    items: &'items [String],
    prefix: &str,
) -> impl Iterator<Item = &'items str> + use<'items> {
    let prefix = prefix.to_owned();

    items
        .iter()
        .map(String::as_str)
        .filter(move |item| item.starts_with(&prefix))
}
```

## Callbacks over borrowed data

A callback that must accept any lifetime uses a higher-ranked bound:

```rust
pub fn apply(line: &str, pick: impl for<'line> Fn(&'line str) -> &'line str) -> usize {
    pick(line).len()
}
```

Passing a named function is often easier than a closure here, because closure lifetime inference can
fail.
