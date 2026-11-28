# Zero-copy data

Borrowing from the input buffer avoids allocations, but ties the value to that buffer. Use it for
short-lived processing of large inputs; deserialize into owned types for anything stored.

## serde lifetimes

| Bound | Meaning |
|---|---|
| `T: Deserialize<'de>` | `T` may borrow from an input living for `'de` |
| `T: DeserializeOwned` | `T` borrows nothing; required when the buffer is temporary, as with `from_reader` |

| Field type | Behaviour with `serde_json::from_str` |
|---|---|
| `&'a str` | Borrows; **fails** if the string contains an escape such as `\n` |
| `Cow<'a, str>` with `#[serde(borrow)]` | Borrows when possible, allocates when it must |
| `Cow<'a, str>` without the attribute | Always allocates |
| `String` | Always allocates |

Prefer `Cow` with `#[serde(borrow)]` unless escapes are impossible by contract.

```rust
use serde::Deserialize;
use std::borrow::Cow;

/// A log record read in place from one line of JSON.
#[derive(Debug, Deserialize)]
pub struct Record<'line> {
    pub level: &'line str,
    #[serde(borrow)]
    pub message: Cow<'line, str>,
}

pub fn parse(line: &str) -> serde_json::Result<Record<'_>> {
    serde_json::from_str(line)
}
```

- `#[serde(borrow)]` does not reach every wrapper: `Option<Cow<'a, str>>` still allocates. Test that
  nested fields really borrow, or give them a `deserialize_with` function.
- Binary formats such as postcard can borrow `&str` and `&[u8]` directly.
- `serde_json::value::RawValue` (feature `raw_value`) keeps a subtree unparsed.

Test the borrowing, not only the decoding:

```rust
use serde::Deserialize;
use std::borrow::Cow;

/// A message that should be borrowed when it has no escapes.
#[derive(Deserialize)]
struct Message<'a> {
    #[serde(borrow)]
    text: Cow<'a, str>,
}

#[test]
fn borrows_unescaped_text() {
    let plain: Message<'_> = serde_json::from_str(r#"{"text":"ok"}"#).expect("plain text decodes");
    let escaped: Message<'_> =
        serde_json::from_str(r#"{"text":"a\nb"}"#).expect("escaped text decodes");

    assert!(matches!(plain.text, Cow::Borrowed(_)));
    assert!(matches!(escaped.text, Cow::Owned(_)));
}
```

## Reading without deserializing

| Tool | What you get |
|---|---|
| rkyv | Archived Rust types accessed directly in the buffer |
| FlatBuffers, Cap'n Proto | Schema-generated readers over the buffer |
| zerocopy, bytemuck | A fixed-layout struct viewed over raw bytes |

- The buffer must satisfy the type's alignment, and must outlive every view.
- Validate untrusted bytes. Skipping validation is `unsafe` for a reason.
- Fixed layouts need explicit `repr`, explicit endianness and no padding surprises.

Format choice and examples: `rust-serialization:serialization`, if installed.

## Shared ownership of bytes

When slices must outlive the function that read them, for example handed to tasks, use
`bytes::Bytes`: slicing and cloning share one allocation. A small slice keeps the whole buffer alive,
so copy out long-lived fragments of large buffers.
