# UniFFI

One Rust definition, generated bindings for Kotlin, Swift, Python and Ruby. Go, C# and React Native
have third-party generators that support specific UniFFI versions. Checked with UniFFI 0.33.

## Setup

```toml
[lib]
name = "lookup"
crate-type = ["cdylib", "staticlib", "rlib"]

[dependencies]
async-trait = "0.1"
thiserror = "2"
uniffi = { version = "0.33", features = ["cli"] }
```

The generator must match the library's UniFFI version, so build it from the same workspace, as
`src/bin/uniffi-bindgen.rs`:

```rust
fn main() {
    uniffi::uniffi_bindgen_main();
}
```

```bash
cargo build --release
cargo run --release --bin uniffi-bindgen -- generate target/release/liblookup.so \
    --language python --out-dir target/bindings
```

A separate tool crate keeps the `cli` feature out of the shipped library.

## Interface

```rust
use std::sync::Arc;

uniffi::setup_scaffolding!();

/// Why a lookup failed.
#[derive(Debug, thiserror::Error, uniffi::Error)]
pub enum FetchError {
    #[error("no such key")]
    Missing,
    #[error("the host failed: {reason}")]
    Host { reason: String },
}

impl From<uniffi::UnexpectedUniFFICallbackError> for FetchError {
    fn from(error: uniffi::UnexpectedUniFFICallbackError) -> Self {
        Self::Host {
            reason: error.reason,
        }
    }
}

/// Storage implemented by the host language.
#[uniffi::export(foreign)]
#[async_trait::async_trait]
pub trait Store: Send + Sync {
    async fn get(&self, key: String) -> Result<String, FetchError>;
}

#[uniffi::export]
pub async fn shout(store: Arc<dyn Store>, key: String) -> Result<String, FetchError> {
    Ok(store.get(key).await?.to_uppercase())
}
```

## Rules

- `#[uniffi::export(foreign)]` marks a trait the host implements; `export(rust, foreign)` allows both
  sides. Prefer these over the older `with_foreign` and `callback_interface` flags.
- Do not name a type after a host built-in, such as Python's `LookupError`.
- Give errors from foreign callbacks a `From<UnexpectedUniFFICallbackError>` conversion, so an
  unexpected host exception becomes an error instead of a panic.
- Exported futures are driven by the host. An export that needs Tokio takes
  `async_runtime = "tokio"` and the `uniffi` feature `tokio`; without them Tokio calls panic with
  "there is no reactor running".
- Objects cross as `Arc`; use interior synchronization, since the host can call from any thread.
- Records are copied on every crossing. Keep large state in an object.
- Check the release notes before upgrading; minor versions change generated code.
- Compile and run a test in each target language.
