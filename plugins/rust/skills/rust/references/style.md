# Style

## Layout

```rust
/// Totals for the prices accepted from one batch.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Summary {
    pub accepted: usize,
    pub total_cents: u64,
}

pub fn summarize(prices: &[u64], limit: u64) -> Summary {
    let mut summary = Summary::default();

    for &price in prices {
        if price > limit {
            continue;
        }

        summary.accepted += 1;
        summary.total_cents += price;
    }

    summary
}
```

- A function or closure body of one expression, or one statement plus the trailing expression, needs
  no blank line, however rustfmt wraps it.
- No late initialization without a reason.
- Run `cargo fmt --all`. Do not hand-format around rustfmt.
- `#[rustfmt::skip]` is only for deliberate alignment (such as a matrix) or generated code, never
  for preference.

## Comments and docs

- Explanations go in item docs. Keep them short and do not restate the code.
- Document `# Panics` for inputs that can panic, and the invariants of `unsafe` items.
- Omit variant docs when the variant name already says what it is.
- Public crates benefit from `#![warn(missing_docs)]`.
- Write full sentences in Markdown, add examples where they show how the crate works, and do not
  explain the language itself. A comment says something the code does not.
- Write documentation directly rather than generating it from macros.
- Check docs the way CI should: `RUSTDOCFLAGS="-D warnings" cargo doc --workspace --no-deps`.

## Implementation habits

- Keep functions small enough to read on their own. Extract logical steps instead of growing an
  orchestration function.
- Keep combinator chains short. Do not build them inside a `for` header. Use `for_each` only when it
  is justified.
- Join more than two strings, or substitute into a literal, with `format!` or `write!`, not
  `str::replace`.
- Annotate a type a familiar reader cannot infer, especially for `.into()`, `.parse()` and long
  iterator chains. Prefer a binding annotation over a turbofish.
- On `#[non_exhaustive]` enums, name every variant you care about; `_` covers only the rest.
- Reduce repeated scaffolding with shared helpers and types, then an internal `macro_rules!` when a
  function cannot express the repetition.
- Prefer direct implementations. Do not add capabilities nobody asked for.

## Where these rules differ from Google's

| Topic | Google | Here |
|---|---|---|
| `//` comments in bodies | Allowed | Only the listed exceptions |
| Unclear `bool` parameter | Enum, or a comment at the call site | Enum |
| Item docs | Public APIs | Every struct, enum and trait |
| `catch_unwind` | Allowed as unrelied-upon defence in depth | Not in first-party code |
