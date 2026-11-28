# Serde and wire formats

## Feature unification changes wire behaviour

Serde-related features are additive across the whole build. A dependency can enable one that changes
how a type from another crate serializes. With `rust_decimal`:

- A transitively enabled `serde-str` makes a bare `Decimal` field accept only strings. The symptom
  can be an opaque "error decoding response body" from the HTTP client.
- `serde-float` can switch serialization to lossy floating point across the application.

Pin the format on every field instead of relying on the default impl. Enable `serde-with-str`.

```rust
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

/// An amount encoded as a string on the wire.
#[derive(Debug, Serialize, Deserialize)]
pub struct Amount {
    #[serde(with = "rust_decimal::serde::str")]
    pub value: Decimal,
}
```

For a wire value that is a JSON number, enable `serde_json/arbitrary_precision` and parse the
number's text. Without that feature `serde_json::Number` has already gone through `f64`, so long
fractions lose digits.

```rust
use rust_decimal::Decimal;
use serde::de;
use serde::{Deserialize, Deserializer};
use serde_json::Number;

/// A rate received as a JSON number.
#[derive(Debug, Deserialize)]
pub struct Rate {
    #[serde(deserialize_with = "decimal_from_number")]
    pub value: Decimal,
}

fn decimal_from_number<'de, D>(deserializer: D) -> Result<Decimal, D::Error>
where
    D: Deserializer<'de>,
{
    let text = Number::deserialize(deserializer)?.to_string();

    Decimal::from_str_exact(&text)
        .or_else(|_| Decimal::from_scientific(&text))
        .map_err(de::Error::custom)
}
```

`arbitrary_precision` is itself build-wide. Test decoding in the crate that produces the binary, so
the tests see the binary's resolved features; an isolated library test can pass while the
application fails.

## Money

- Keep money in decimals, never `f64`.
- Compute derived figures at full precision and round once, when constructing the result.
- Split totals with largest-remainder allocation so shares sum exactly.
- Define one storage scale and apply it on write.

## Wire contracts

- Put wire types in their own module or crate, and bump a protocol version for incompatible changes.
- Use `#[serde(transparent)]` newtypes to name a concrete type without changing the JSON.
- Reject unknown keys in configuration (`#[serde(deny_unknown_fields)]`) and name the offending path.
- Pin checksum or digest encodings with regression tests. Never update an expected digest silently:
  an encoding change is a compatibility change.
- When a persisted record gains a field, define the fallback for records written before it.
- Never drop or retype a field that an older migration or writer still produces.
- Carry currency with the amount (`Money { value, currency }`). Make `add` and `sub` return
  `Result` and reject mismatched currencies; convert explicitly with a named rate source, because
  implicit conversion hides rates and is not associative.
