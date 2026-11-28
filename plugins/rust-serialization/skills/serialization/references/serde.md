# serde

## Common attributes

| Attribute | Effect |
|---|---|
| `rename_all = "camelCase"` | Wire naming for a whole type |
| `deny_unknown_fields` | Reject unknown keys; good for configuration |
| `default` | Fill a missing field |
| `skip_serializing_if` | Omit a value; self-describing formats only |
| `transparent` | A newtype serializes as its inner value |
| `try_from = "Raw"` | Validate while deserializing |
| `with`, `deserialize_with` | Custom encoding for one field |
| `flatten` | Merge a nested struct; not supported with `deny_unknown_fields` |

## Validate on the way in

```rust
use serde::Deserialize;

/// A port number that is never zero.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(try_from = "u16")]
pub struct Port(u16);

impl Port {
    pub const fn get(self) -> u16 {
        self.0
    }
}

/// Zero is not a usable port.
#[derive(Debug, thiserror::Error)]
#[error("port must not be zero")]
pub struct ZeroPort;

impl TryFrom<u16> for Port {
    type Error = ZeroPort;

    fn try_from(value: u16) -> Result<Self, Self::Error> {
        if value == 0 {
            return Err(ZeroPort);
        }

        Ok(Self(value))
    }
}
```

## Enum representations

| Representation | JSON shape | Works in postcard |
|---|---|---|
| Externally tagged (default) | `{"Kind":{..}}` | Yes |
| `tag = "type"` | `{"type":"Kind",..}` | No |
| `tag = "t", content = "c"` | `{"t":"Kind","c":..}` | No |
| `untagged` | `{..}` | No |

In JSON, prefer an explicit tag. `untagged` tries variants in order, hides errors and can match the
wrong one. For a type shared with a binary format, keep the default representation and avoid
`flatten`.

## Packed values

Keep logical fields typed in memory and pack them only in custom `Serialize` and `Deserialize`
impls. Use `bitflags` for combinable flags rather than integer constants.

## Open sets

An enum rejects unknown values. If an older reader must keep them, deserialize into a newtype over
the string or number, with named constants.

## Errors

For nested configuration, report the path of the failing key; the `serde_path_to_error` crate adds
it.
