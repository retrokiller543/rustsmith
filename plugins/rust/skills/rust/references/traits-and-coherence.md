# Traits, coherence and generics

## Overlapping impls and upstream types

A blanket impl plus a dedicated impl compiles only when the compiler can prove they never overlap.

- It can prove it for a **local** type that does not implement the blanket's bound.
- It cannot for an **upstream** type: `impl<T: DeserializeOwned> Decodes<T>` beside
  `impl Decodes<bytes::Bytes>` fails with E0119, because the defining crate may add the bound later.
  Wrap it in a local newtype.

```rust
use serde::de::DeserializeOwned;

/// Turns a response body into `T`.
pub trait Decodes<T> {
    fn decode(&self, body: &[u8]) -> Option<T>;
}

/// A body returned as raw bytes.
pub struct OctetStream(pub Vec<u8>);

/// The codec used for every body.
pub struct Codec;

impl<T: DeserializeOwned> Decodes<T> for Codec {
    fn decode(&self, body: &[u8]) -> Option<T> {
        serde_json::from_slice(body).ok()
    }
}

impl Decodes<OctetStream> for Codec {
    fn decode(&self, body: &[u8]) -> Option<OctetStream> {
        Some(OctetStream(body.to_vec()))
    }
}
```

An impl that only compiles because an upstream type lacks a trait (such as `Result` not
implementing `Serialize`) may be intentional. Check before "fixing" it.

## Orphan rules

- Put a trait impl in the crate that owns the trait or the type. This often decides which crate a
  feature-gated impl belongs in.
- Wrap a foreign type, including a bare function pointer, in a newtype to implement a trait for it.
- On a generic wrapper, implement `Clone` and `Copy` by hand when `derive` would add an unwanted
  `C: Clone` or `C: Copy` bound.

## Design

- Keep a cross-cutting trait to methods every implementer really supports. Put backend-specific
  hooks on the concrete type, and keep a concrete reference beside the `dyn` one where needed. No
  no-op methods.
- Decide dyn compatibility up front. Async and `impl Trait` methods remove it.
- Rust has no cross-crate friend visibility. Use `pub(crate)` plus narrow `#[doc(hidden)]` hooks
  rather than a public API meant only for sibling crates.
- Use `TypeId` only for in-process association. Persisted and wire identifiers are separate, stable
  values.
