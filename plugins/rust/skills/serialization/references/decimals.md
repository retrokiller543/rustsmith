# Decimals and money

Never use `f64` for money. Use a decimal type or integer minor units, and carry the currency with
the amount.

## Feature unification changes wire behaviour

Serde features of `rust_decimal` apply to the whole build, so any dependency can enable them:

- `serde-str` makes a bare `Decimal` field accept only strings. The symptom can be an opaque "error
  decoding response body" from an HTTP client.
- `serde-float` switches serialization to lossy floating point.

Pin the format on every field. Enable `serde-with-str`.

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

## Numbers on the wire

When the other side sends a JSON number, enable `serde_json/arbitrary_precision` and parse its text.
Without that feature the number has already passed through `f64` and long fractions lose digits.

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

`arbitrary_precision` is build-wide too; test in the crate that produces the binary.

## Arithmetic

- Compute at full precision and round once, with a stated rounding strategy.
- Choose one storage scale and apply it on write.
- When splitting a total, distribute the remainder so the parts sum exactly.
- Make mixed-currency arithmetic return an error, and convert explicitly with a named rate.
- Use checked arithmetic where input controls the magnitude.
