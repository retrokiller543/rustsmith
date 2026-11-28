# Errors and panics

## Choosing the type

| Situation | Use |
|---|---|
| Absence with no detail | `Option` |
| Caller needs context, library crate | `thiserror` enum, or hand-written enum if dependency-light |
| Binary or prototype | `anyhow` is acceptable |
| Bug or violated invariant | panic with `expect` or an assertion message |

```rust
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

/// Failures while loading a settings file.
#[derive(Debug, thiserror::Error)]
#[non_exhaustive]
pub enum LoadError {
    #[error("could not read {}", path.display())]
    Read {
        path: PathBuf,
        #[source]
        source: io::Error,
    },
    #[error("{} is empty", path.display())]
    Empty { path: PathBuf },
}

pub fn load(path: &Path) -> Result<String, LoadError> {
    let text = fs::read_to_string(path).map_err(|source| LoadError::Read {
        path: path.to_owned(),
        source,
    })?;

    if text.is_empty() {
        return Err(LoadError::Empty {
            path: path.to_owned(),
        });
    }

    Ok(text)
}
```

## Structure

- Each crate owns the errors it produces, usually in `error.rs`. An upper layer wraps the lower
  layers' errors in its own enum.
- Keep the typed error as a field or source. Do not flatten it to a `String`; callers lose the
  ability to match it.
- Give distinct outcomes distinct variants so callers can match them (`NotFound` versus
  `TooManyRows`).
- Messages are human-readable and name the offending path, key or token.
- Keep diagnostic wording out of anything hashed or persisted as identity, so rewording a message
  does not change a checksum.

## Behaviour

- Refuse an unsupported operation with a typed error during validation or planning. Do not
  approximate it.
- Validate everything checkable before side effects start, so an invalid plan cannot half-apply.
- Security-relevant hooks and checks fail closed.
- When ignoring an error is deliberate, say why in a comment on the function.
- Do not call `catch_unwind` in first-party code.
- Never reach inside a poisoned mutex.
- Assertion messages state the expectation and whether failure means API misuse or a bug. Include
  the offending value, and do not merely repeat the condition.
