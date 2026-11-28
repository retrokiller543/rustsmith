# Panics, exceptions and recovery

## A panic corrupts the instance

With the default `panic = "abort"`, JavaScript receives `RuntimeError: unreachable`, without the
message. The instance still accepts calls, but nothing was cleaned up:

- A borrowed `RefCell` or held lock stays held, so unrelated calls fail later.
- The object whose method panicked stays borrowed: `&mut self` calls and `free()` fail.
- In an `async` export, the promise **never settles**. A caller waiting on it hangs.

Treat any trap as fatal: reload, replace the worker, or reinitialize. Install a hook so the message
reaches the console:

```rust
use wasm_bindgen::prelude::*;

#[wasm_bindgen(start)]
pub fn start() {
    console_error_panic_hook::set_once();
}

/// Replaces the instance before the next call. All state is lost.
#[wasm_bindgen]
pub fn reset() {
    wasm_bindgen::handler::schedule_reinit();
}
```

After a reinitialization, discard every old handle without calling anything on it, `free()`
included: calls throw `Invalid stale object from previous Wasm instance` or trap.

## Unwinding panics

Built with `-Cpanic=unwind`, a panic throws `PanicError` with the message, rejects the promise of an
`async` export, and runs destructors. It needs nightly and a rebuilt standard library, plus a
runtime with WebAssembly exception handling:

```bash
RUSTFLAGS="-Cpanic=unwind" cargo +nightly build --release --target wasm32-unknown-unknown \
    -Zbuild-std=std,panic_unwind
```

Aborts such as out-of-memory and stack overflow remain fatal. See
`wasm_bindgen::handler::set_on_abort`. Adopting nightly needs approval.

## JavaScript exceptions skip destructors

An exception thrown by an imported function passes straight through Rust frames: guards are not
dropped, borrows stay held, and a `&mut self` object stays locked for good.

Declare every import that can throw with `catch`:

```rust
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(catch, js_namespace = JSON, js_name = parse)]
    fn parse_json(text: &str) -> Result<JsValue, JsValue>;
}

pub fn parse(text: &str) -> Result<JsValue, JsValue> {
    parse_json(text)
}
```

`js_sys::Function::call*` and most `web_sys` methods that can throw already return `Result`.
