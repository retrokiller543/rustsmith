# Type and architecture patterns

## Open value or closed set

| The value | Model it as | Unknown input |
|---|---|---|
| Must be kept, forwarded or reported by an older peer (status codes, user-extensible sets) | newtype, like `http::StatusCode` | preserved |
| Owned by you, never meaningfully unknown | `#[non_exhaustive]` enum | rejected at decode |

Do not add an `Unknown(u8)` variant.

```rust
/// Status code carried on the wire; unknown values are forwarded unchanged.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Status(u16);

impl Status {
    pub const OK: Self = Self(0);

    pub const fn new(code: u16) -> Self {
        Self(code)
    }

    pub const fn code(self) -> u16 {
        self.0
    }
}

/// Frame kinds owned by this protocol.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[non_exhaustive]
pub enum FrameKind {
    Request,
    Response,
}

/// A frame kind byte this version does not define.
#[derive(Debug, thiserror::Error)]
#[error("unknown frame kind {0}")]
pub struct UnknownFrameKind(pub u8);

impl TryFrom<u8> for FrameKind {
    type Error = UnknownFrameKind;

    fn try_from(byte: u8) -> Result<Self, Self::Error> {
        match byte {
            0 => Ok(Self::Request),
            1 => Ok(Self::Response),
            other => Err(UnknownFrameKind(other)),
        }
    }
}
```

## Pluggable implementations

Associated types and consts carry what differs per implementation. Give an identifier that must be
unique no default.

```rust
use std::convert::Infallible;

/// A destination for finished reports.
pub trait Exporter {
    type Error;

    const NAME: &'static str;

    fn export(&self, report: &str) -> impl Future<Output = Result<(), Self::Error>> + Send;
}

/// An exporter that throws reports away.
pub struct Discard;

impl Exporter for Discard {
    type Error = Infallible;

    const NAME: &'static str = "discard";

    async fn export(&self, _report: &str) -> Result<(), Self::Error> {
        Ok(())
    }
}
```

Reject duplicate identifiers once, at registration, with an error that names both sides.

## Layering

- Separate building a description, rendering it and executing it. Building performs no I/O, which
  makes the core testable without external services.
- Keep rules in services and data access in repositories. Keep the storage library out of the
  domain API.
- Write decision rules as pure functions over data so they can be tested without the system around
  them.
- Express states and transitions in types (typestate) where a wrong order would be a bug. Do not
  erase the type state for convenience.

## Explicit capability

- Names alone do not define behaviour. Types and explicit attributes do.
- Make powerful behaviour opt-in: a type gets write or delete operations only if it asks for them.
- A destructive operation takes an explicit target. Never fall back to an ambient default.

## Leases

A holder of a lock or lease outside the process can lose it without noticing. Issue an increasing
fencing token with each lease, have storage reject writes carrying a stale one in the same
transaction, and report "lease lost" as its own outcome.
