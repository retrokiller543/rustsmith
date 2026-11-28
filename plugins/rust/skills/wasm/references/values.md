# Values across the boundary

## Primitives are coerced

Generated bindings do not check argument types in release builds. TypeScript types help only
callers that are type-checked.

| Parameter | JavaScript passes | Rust receives |
|---|---|---|
| `u32` | `-1` | `4294967295` |
| `u32` | `1.9`, `"7"` | `1`, `7` |
| `u32` | `"x"`, `undefined`, `null`, `{}`, `NaN` | `0` |
| `i8` | `200` | `-56` |
| `u64` | `-1n`, `2n ** 64n` | `u64::MAX`, `0` |
| `u64` | `5` (not a `BigInt`) | throws `TypeError` |
| `bool` | `"false"`, `0`, `1`, `{}` | `false` |
| `Option<u32>` | `undefined` or `null`, `-1` | `None`, `Some(4294967295)` |
| `Vec<u8>` | `[1, 256, -1]` | `[1, 0, 255]` |
| `&str` | `5` | `memory access out of bounds` |

A `--dev` build rejects some of these with a clear message, so release behaviour differs.

Validate anything untrusted inside Rust by taking the raw value:

```rust
use wasm_bindgen::prelude::*;

/// Rejects what a `u32` parameter would silently coerce.
#[wasm_bindgen(js_name = pageSize)]
pub fn page_size(
    #[wasm_bindgen(unchecked_param_type = "number")] size: JsValue,
) -> Result<u32, JsError> {
    Ok(serde_wasm_bindgen::from_value(size)?)
}

/// Rejects a negative or oversized `bigint` instead of wrapping it.
#[wasm_bindgen(js_name = recordId)]
pub fn record_id(
    #[wasm_bindgen(unchecked_param_type = "bigint")] id: JsValue,
) -> Result<u64, JsError> {
    u64::try_from(id).map_err(|_| JsError::new("id must be an unsigned 64-bit bigint"))
}
```

## Numbers and text

- `usize` is 32 bits. Arithmetic that fits natively truncates or wraps: `5000_usize << 20` is
  silently wrong. Use `u64` for sizes and convert with `try_from`.
- JavaScript numbers are exact only to 2^53. Pass large integers as `BigInt` and decimals as
  strings; report invalid input as an error or an absent value.
- Strings are copied and re-encoded. A lone UTF-16 surrogate becomes U+FFFD; take `js_sys::JsString`
  when text must survive unchanged.

## Enums

- A C-like enum arrives as a number, and an unknown number throws.
- A string enum accepts **any** value: an unknown one becomes a hidden `__Invalid` variant, so a
  `match` needs an arm for it. Reject it there. Returned to JavaScript it is `undefined`.
- Variants with exactly one unnamed field export as an **untagged** union. With `Circle(u32)` and
  `Square(u32)`, `Square(2)` is the number 2 and comes back as `Circle(2)`.
- Other variants with data are rejected. Use serde with a tag for data enums.

## Errors

- `Err(JsValue::from_str(..))` throws a bare string: no stack, and `instanceof Error` is false.
- Return `Result<T, JsError>`, which throws an `Error`.
- `JsError` and other JavaScript calls panic on native targets. Return your own error type from the
  logic and convert in the exported function.

## Structured data with serde

`serde-wasm-bindgen` defaults surprise JavaScript callers:

| Rust | Becomes | Consequence |
|---|---|---|
| `HashMap` | `Map` | `JSON.stringify` gives `{}` |
| `None` | `undefined` | The field disappears from JSON |
| `u64` above 2^53 | An error | Serialization fails at runtime |
| Number above 2^53 into `u64` | An error | Send a `bigint` |
| Unknown field | Ignored, even with `deny_unknown_fields` | Typos in optional fields go unnoticed |
| `Map` into a struct | `missing field` error | Pass a plain object |

`Serializer::json_compatible()` gives plain objects and `null`;
`serialize_large_number_types_as_bigints(true)` handles large integers.

## TypeScript types with tsify

Checked with tsify 0.5.8.

```toml
tsify = { version = "0.5", default-features = false, features = ["js"] }
```

The default `json` feature converts through JSON text: a `u64` above 2^53 is silently rounded, an
incoming `Map` arrives empty, and a `bigint` argument throws from inside Rust.

- Pass `Ts<T>` and convert inside the function. The `into_wasm_abi` and `from_wasm_abi` attributes
  are deprecated: invalid input leaks memory on every call, and a value that cannot be serialized
  traps the instance.
- With `js`, a map is a `Map`, `u64` is declared `number` and fails above 2^53, and `Option` is a
  required key typed `T | undefined`. Choose with the `hashmap_as_object`,
  `large_number_types_as_bigints` and `missing_as_null` attributes.
- Serialization follows the attributes of the **converted** type only. Those on nested types change
  their declarations but not their values, so repeat them on every type you convert.
- Generic return types lose their arguments (`Promise<Page>`). Return a named
  `#[serde(transparent)]` newtype of the concrete type, which declares
  `type SummaryPage = Page<Summary>`; the wire format is unchanged.

```rust
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use tsify::{Ts, Tsify};
use wasm_bindgen::prelude::*;

#[derive(Serialize, Deserialize, Tsify)]
#[tsify(hashmap_as_object, large_number_types_as_bigints, missing_as_null)]
pub struct Summary {
    pub counts: HashMap<String, u32>,
    pub total: u64,
    pub note: Option<String>,
}

#[derive(Serialize, Deserialize, Tsify)]
pub struct Page<T> {
    pub items: Vec<T>,
}

#[derive(Serialize, Deserialize, Tsify)]
#[serde(transparent)]
#[tsify(hashmap_as_object, large_number_types_as_bigints, missing_as_null)]
pub struct SummaryPage(pub Page<Summary>);

#[wasm_bindgen]
pub fn total(summary: Ts<Summary>) -> Result<u64, JsError> {
    Ok(summary.to_rust()?.total)
}

#[wasm_bindgen]
pub fn paginate(summary: Ts<Summary>) -> Result<Ts<SummaryPage>, JsError> {
    let items = vec![summary.to_rust()?];

    Ok(SummaryPage(Page { items }).into_ts()?)
}
```

## Generated declarations

- Generic or borrowing types usually cannot be exported. Bind owned types; when decoding, a
  `Cow<'a, T>` field works with owned decoding and `&'a str` does not.
- Names stay `snake_case` unless `js_name` changes them. Every `impl` block of a renamed struct
  needs `js_class`, or binding generation fails.
- Doc comments on exported items appear in users' `.d.ts`. Keep internal notes off them.
- Generated code naming `wasm_bindgen` or `tsify` by absolute path requires users to depend on them
  directly.
- Keep exported data types plain and export computations as functions.
- Build, then read the `.d.ts`.
