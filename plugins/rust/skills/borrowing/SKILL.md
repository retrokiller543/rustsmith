---
name: borrowing
description: Use when designing or fixing Rust code around borrowed data - lifetimes, borrow checker errors, "does not live long enough", 'static bound errors, removing clones, Cow, zero-copy parsing or deserialization, structs that hold references, self-referential data, or sharing borrowed data with threads and futures.
---

# Borrowing

Borrow when the source outlives the use. Own when the value must be kept, sent away or changed
independently.

`T: 'static` does not mean "lives forever". It means the type holds no shorter-lived borrow, so every
owned `String` or `Vec<u8>` satisfies it.

## Choosing

| Situation | Use |
|---|---|
| Only read | `&T`, `&str`, `&[T]`, `Option<&T>` |
| Usually unchanged, sometimes rewritten | `Cow<'a, T>` |
| Stored beyond the call | Take ownership; do not borrow and clone inside |
| Views into a large buffer | `struct View<'a>` with the buffer owned by the caller |
| Parallel work that ends before the function returns | Scoped threads, `join!`, borrowing streams |
| Detached threads or tasks | Move owned data, or share an `Arc` |
| Views that must travel with their buffer | Ranges or indices; shared slices such as `bytes::Bytes` |

## Before reaching for `.clone()`

1. Shorten the first borrow so it ends before the second begins.
2. Borrow separate fields rather than all of `self`.
3. Move out and back with `mem::take`, `mem::replace` or `Option::take`.
4. Use the map entry API, or look up before allocating a key.
5. Return an index or key instead of a reference, then borrow again.
6. Collect what you need first, then mutate.

A clone is right when two owners really need independent values, or when the borrow structure would
be much harder to understand than the copy costs.

## Rules

- Tie returned borrows to the data they come from, not to the temporary that found them.
- Keep lifetimes out of long-lived application state; own there and borrow in the code that reads.
- Never extend a lifetime with `unsafe` or `transmute`.
- Do not use `Box::leak` to satisfy `'static`, except for values that truly live for the program.
- Name lifetimes after what they borrow (`'input`, `'config`) when there is more than one.

## References

| Task | File |
|---|---|
| Signatures, returned borrows, `Cow`, lookups, lifetime capture | [references/apis.md](references/apis.md) |
| Splitting borrows, borrow errors, self-referential data | [references/structures.md](references/structures.md) |
| Sharing borrowed data with threads and futures | [references/concurrency.md](references/concurrency.md) |
| Zero-copy with serde and binary layouts | [references/data-layouts.md](references/data-layouts.md) |
