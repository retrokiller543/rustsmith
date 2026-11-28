---
name: ffi
description: Use when exposing Rust to other languages - UniFFI bindings for Swift or Kotlin, foreign callback traits, C-compatible interfaces, or deciding what logic belongs in the Rust core of a multi-platform app.
---

# Rust FFI

## Boundary

- Platform code does UI and platform I/O and passes raw data across. Parsing, business logic, format
  detection and protocol decisions live in Rust, once. Add a Rust method rather than deciding in
  platform code.
- Expose a facade object over service state. Keep `lib.rs` to scaffolding and re-exports, the facade
  in its own module, and feature APIs in focused modules with their own exported `impl` blocks.
- Keep the FFI crate separate from the core, which stays free of binding attributes where possible.

## UniFFI callbacks

Observed with UniFFI 0.28; check the current documentation for your version.

- Foreign callback traits with `async fn` were unsupported and broke dyn compatibility. Use a
  synchronous `#[uniffi::export(with_foreign)]` trait.
- Use `with_foreign`, not `callback_interface`, to pass `Arc<dyn Trait>` as parameters and fields.
- For asynchronous platform work: store a Tokio `oneshot` sender, call the synchronous delegate,
  await the receiver, and let the platform report success or cancellation by calling back into Rust.
  Handle a dropped sender as cancellation.

## Unsafe and C

- Isolate raw FFI in a small crate behind a safe API; keep business logic out of it.
- Every `unsafe` block needs a `SAFETY:` note. Prefer existing safe wrapper crates.
- In-process foreign runtimes bring their own signal handling and toolchain requirements. A separate
  process is often the simpler boundary.
