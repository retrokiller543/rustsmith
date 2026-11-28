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

## Strict fields, packing at the edge

Keep logical fields strictly typed in memory. Pack them only inside custom `Serialize` and
`Deserialize` impls. Use `bitflags` for combinable flags instead of integer constants.

## Provider traits

Associated types and consts carry identity; no default for an identifier that must be unique.

```rust
use std::convert::Infallible;

/// A backend the engine can refresh.
pub trait Provider {
    type Error;

    const ID: &'static str;

    fn refresh(&self) -> impl Future<Output = Result<(), Self::Error>> + Send;
}

/// A provider with nothing to refresh.
pub struct Static;

impl Provider for Static {
    type Error = Infallible;

    const ID: &'static str = "static";

    async fn refresh(&self) -> Result<(), Self::Error> {
        Ok(())
    }
}
```

Reject duplicate identifiers once, at registration, with an error that names both sides.

## Layering

- Separate building a description, rendering it and executing it. Building performs no I/O, which
  makes the core testable without a server.
- Keep rules in services and data access in repositories. Keep the storage library out of the
  domain crate's API.
- Write decision rules as pure functions over data so they can be tested without the system around
  them.
- Express states and transitions in types (typestate) where a wrong order would be a bug. Do not
  erase the type state for convenience.

## Explicit capability

- Names alone do not define behaviour. Attributes and types do.
- Generated or dangerous behaviour is opt-in: a type gets write operations only if it derives them.
- Never let a destructive tool act on an implicit target such as "the current context".

## Guarded writes

When a lock or lease protects shared state, every write verifies the fencing token in the same
transaction and returns a distinct "lock lost" outcome. Apply this to every new write path.
