# Kind-based errors, in the style of `std::io::Error`

One opaque struct holding a fieldless `kind` and a boxed cause, instead of one enum variant per
failure.

## Which shape

| Prefer an enum | Prefer a struct with a kind |
|---|---|
| Each failure carries different typed data | Callers branch only on the category |
| Callers should handle failures exhaustively | Many operations share one set of categories |
| Causes come from a few known types | Pluggable backends produce arbitrary causes |
| The set of failures is stable | Detail must grow without breaking callers |
| | The error type must stay small |

Default to the enum.

## Shape

```rust
use std::error;
use std::fmt;

/// What went wrong with a store operation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[non_exhaustive]
pub enum ErrorKind {
    NotFound,
    Conflict,
    Unavailable,
}

/// The boxed cause of a store failure.
pub type Source = Box<dyn error::Error + Send + Sync>;

/// A failed store operation.
#[derive(Debug)]
pub struct Error {
    kind: ErrorKind,
    source: Option<Source>,
}

impl Error {
    pub fn new(kind: ErrorKind, source: impl Into<Source>) -> Self {
        Self {
            kind,
            source: Some(source.into()),
        }
    }

    pub const fn kind(&self) -> ErrorKind {
        self.kind
    }
}

impl From<ErrorKind> for Error {
    fn from(kind: ErrorKind) -> Self {
        Self { kind, source: None }
    }
}

impl fmt::Display for Error {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        let message = match self.kind {
            ErrorKind::NotFound => "item not found",
            ErrorKind::Conflict => "item was changed concurrently",
            ErrorKind::Unavailable => "store is unavailable",
        };

        formatter.write_str(message)
    }
}

impl error::Error for Error {
    fn source(&self) -> Option<&(dyn error::Error + 'static)> {
        self.source.as_deref().map(|source| source as _)
    }
}
```

- Keep the fields private, so context can be added later.
- Mark the kind `#[non_exhaustive]`.
- Expose a cause through `Display` or `source()`, not both, or reports repeat it.
- Add accessors such as `is_retryable` when callers would otherwise match several kinds.

## Using `std::io::Error` itself

Use it when implementing or extending I/O: `Read`, `Write`, their async forms, and code whose
failures really are I/O failures. Do not make it the general error type of an unrelated domain.

- `io::Error::new(kind, cause)` attaches a cause with a meaningful kind.
- `io::Error::other(cause)` when no kind fits.
- Choose `InvalidData` for bad content, `InvalidInput` for bad arguments, `UnexpectedEof` for
  truncation.
- A custom cause is reached with `get_ref` and `downcast_ref`; `source()` skips past it.

```rust
use std::io;
use std::num::ParseIntError;

pub fn invalid_data(cause: ParseIntError) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, cause)
}

pub fn parse_cause(error: &io::Error) -> Option<&ParseIntError> {
    error.get_ref()?.downcast_ref()
}
```
