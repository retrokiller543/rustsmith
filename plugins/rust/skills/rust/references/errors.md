# Errors and panics

## Choosing the type

| Situation | Use |
|---|---|
| Absence with no detail | `Option` |
| Library: failures with different data | `thiserror` enum, or hand-written enum if dependency-light |
| Library: callers branch only on a category | struct with a kind, see [error-kinds.md](error-kinds.md) |
| Binary or prototype | `anyhow` is acceptable |
| An end user reads it | a diagnostic report, see [diagnostics.md](diagnostics.md) |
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
  layers' errors in its own type.
- Keep the typed error as a field or source. Do not flatten it to a `String`; callers lose the
  ability to match it.
- Give distinct outcomes distinct variants or kinds so callers can match them (`NotFound` versus
  `TooManyRows`).
- Messages are human-readable and name the offending path, key or token.
- Do not derive persisted identifiers or checksums from error or display text.

## Behaviour

- Refuse an unsupported operation early with a typed error. Do not approximate it.
- Validate everything checkable before side effects start, so invalid input cannot half-apply.
- Security checks fail closed: an error means refusal.
- When ignoring an error is deliberate, say why in a comment on the function.
- Do not call `catch_unwind` in first-party code.
- Never reach inside a poisoned mutex.
- Assertion messages state the expectation and whether failure means API misuse or a bug. Include
  the offending value, and do not merely repeat the condition.
