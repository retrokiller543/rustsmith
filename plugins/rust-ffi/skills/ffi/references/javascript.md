# JavaScript and TypeScript

| Target | Use |
|---|---|
| Node or Bun, native code | napi-rs (Node-API) |
| Browsers and edge runtimes | WebAssembly, see `rust-ffi:wasm` |
| One runtime's own FFI over a C library | The runtime's FFI over a [C ABI](c-abi.md) |

## napi-rs

Checked with `napi` 3.16.

`Cargo.toml`:

```toml
[lib]
crate-type = ["cdylib"]

[dependencies]
napi = { version = "3", features = ["napi6"] }
napi-derive = "3"

[build-dependencies]
napi-build = "2"
```

`build.rs`:

```rust
fn main() {
    napi_build::setup();
}
```

`src/lib.rs`:

```rust
use napi::bindgen_prelude::{AsyncTask, BigInt};
use napi::{Env, Error, Result, Task};
use napi_derive::napi;

/// Returns the longest word, or `null` when there is none.
#[napi]
pub fn longest_word(text: String) -> Option<String> {
    text.split_whitespace()
        .max_by_key(|word| word.chars().count())
        .map(str::to_owned)
}

/// Doubles an unsigned 64-bit integer.
#[napi]
pub fn double(value: BigInt) -> Result<BigInt> {
    let (negative, value, lossless) = value.get_u64();
    let doubled = value.checked_mul(2).filter(|_| !negative && lossless);

    doubled
        .map(BigInt::from)
        .ok_or_else(|| Error::from_reason("value is out of range"))
}

/// A word count computed away from the event loop.
pub struct CountWords {
    text: String,
}

#[napi]
impl Task for CountWords {
    type Output = u32;
    type JsValue = u32;

    fn compute(&mut self) -> Result<u32> {
        u32::try_from(self.text.split_whitespace().count())
            .map_err(|error| Error::from_reason(error.to_string()))
    }

    fn resolve(&mut self, _env: Env, output: u32) -> Result<u32> {
        Ok(output)
    }
}

/// Counts words without blocking, returning a promise.
#[napi]
pub fn count_words(text: String) -> AsyncTask<CountWords> {
    AsyncTask::new(CountWords { text })
}
```

## Rules

- A synchronous export blocks the event loop. Use `AsyncTask` for CPU work, or `async fn` with the
  napi async runtime feature for I/O.
- Call JavaScript from other threads only through a `ThreadsafeFunction`.
- JavaScript numbers lose integer precision above 2^53. Use `BigInt` and check the conversion.
- Return `napi::Result`; an `Err` is thrown as a JavaScript error.
- Add `#[napi(catch_unwind)]` where a panic must become an error. Without it a panic aborts the
  process.
- Choose the lowest Node-API level you need through the `napiN` features. `BigInt` needs `napi6`.
- Build with `@napi-rs/cli` (`napi build --platform --release`), which writes the loader and `.d.ts`,
  and publish prebuilt binaries per platform.
- Test the built addon from JavaScript on each supported runtime.
