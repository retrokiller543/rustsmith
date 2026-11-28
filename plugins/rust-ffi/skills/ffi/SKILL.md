---
name: ffi
description: Use when calling Rust from another language or calling C or C++ from Rust - C ABI, extern functions, cbindgen, bindgen, cxx, PyO3 and maturin for Python, napi-rs for Node and Bun, JNI or the Java FFM API, cgo for Go, UniFFI for Kotlin and Swift, foreign callbacks, or ownership and panics across a language boundary.
---

# Rust FFI

## Choosing a bridge

| Other side | Use | Reference |
|---|---|---|
| C calling Rust | C ABI with a cbindgen header | [c-abi.md](references/c-abi.md) |
| Rust calling C | `-sys` crates, bindgen, `cc` | [c-and-cpp.md](references/c-and-cpp.md) |
| C++ | `cxx` | [c-and-cpp.md](references/c-and-cpp.md) |
| Python | PyO3 and maturin | [python.md](references/python.md) |
| Node, Bun | napi-rs | [javascript.md](references/javascript.md) |
| Browser, edge or Node JavaScript through WebAssembly | wasm-bindgen | `rust-ffi:wasm` |
| Java | FFM API (Java 22+) or `jni` | [java.md](references/java.md) |
| Go | cgo over a C ABI | [go.md](references/go.md) |
| Kotlin, Swift, or several languages at once | UniFFI | [uniffi.md](references/uniffi.md) |

For other languages, start with these and check that they are still maintained:

| Language | Crate |
|---|---|
| C# | `csbindgen` |
| Ruby | `magnus` |
| Elixir, Erlang | `rustler` |
| PHP | `ext-php-rs` |
| Lua | `mlua` |
| Dart, Flutter | `flutter_rust_bridge` |
| Sandboxed plugins in any language | WebAssembly components (`wit-bindgen`, `wasmtime`) |

A separate process speaking a serialized protocol is often the simplest boundary, especially for a
foreign runtime with its own signal handling or toolchain.

## Boundary design

- Keep the binding crate thin and separate from the core, which stays free of binding attributes
  where possible. Test logic in the core.
- Prefer parsing, business logic and protocol decisions in Rust, once. Add a Rust method rather than
  duplicating a decision in each host language.
- Make few, coarse calls. Every crossing costs conversion.
- Every value has one owner. State who frees it, and offer an explicit close for objects holding
  resources; host garbage collectors run late or never.
- Map errors to the host's own mechanism, keeping a category callers can match.
- Assume calls arrive on any thread, concurrently.
- Do not block a host's event loop, interpreter lock or UI thread.
- Check integer ranges and string encodings at the boundary.

## Panics

| Boundary | A panic becomes |
|---|---|
| Hand-written `extern "C"` | Process abort |
| PyO3 | `PanicException`, which `except Exception` misses |
| napi-rs | Process abort, unless the export has `catch_unwind` |
| `jni` inside `with_env` | Handled by the chosen error policy |
| UniFFI | An internal error in the host |
| wasm-bindgen | A trap that leaves the instance corrupt; see `rust-ffi:wasm` |

Return errors for anything a caller can cause. With `panic = "abort"`, nothing is caught.

## Unsafe

- Isolate raw FFI behind a safe API, with business logic outside it.
- Every `unsafe` block needs a `SAFETY:` note.
- Prefer a binding framework over handwritten pointer code.

## Verification and shipping

- Adding a binding crate or tool needs approval.
- Test from the host language against the built artifact; Rust tests alone miss binding errors.
- Build and test one artifact per supported platform and runtime version.
- Keep generator and runtime library versions identical.
- Generate bindings into a build directory; commit them only when asked.
