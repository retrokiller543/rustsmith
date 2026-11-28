# Ownership, borrowing and memory

An exported struct lives in WebAssembly memory. JavaScript holds an object containing only a pointer
to it.

## Handles

- Call `free()` when finished. Generated code also registers a `FinalizationRegistry`, but the
  garbage collector gives no timing guarantee and cannot see how much Rust memory a handle holds.
  Classes implement `Symbol.dispose`.
- Passing a struct **by value** consumes the handle; later use throws
  `null pointer passed to rust`. Take `&T` unless ownership is intended.
- `Vec<T>` of exported structs consumes every element, including those converted before one that
  fails.
- A getter returning a struct creates a new handle on each access. `a.part === a.part` is false,
  mutating the result changes nothing, and each one holds memory. `getter_with_clone` clones on
  every read too.
- A handle is not data: `JSON.stringify`, spread, `structuredClone` and `postMessage` produce
  `{"__wbg_ptr": ..}`. Return plain serde values for state stores, caches, server rendering and
  workers.
- Two copies of a package have separate memories. A handle from one is
  `expected instance of ..` to the other.

## Borrows are checked at runtime

| While | Then | Throws |
|---|---|---|
| A `&mut self` method calls a callback | The callback uses the same object | `recursive use of an object detected which would lead to unsafe aliasing in rust` |
| An `async` method on `&self` is pending | A `&mut self` method is called | The same |
| An `async` method is pending | `free()` or passing by value | `attempted to take ownership of Rust value while it was borrowed` |

A rejected `free()` still clears the JavaScript pointer: the object is unusable and its memory
leaks.

Export `&self` methods over interior state, and release every borrow before an `await` or a call
into JavaScript:

```rust
use std::cell::RefCell;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
#[derive(Default)]
pub struct Basket {
    skus: RefCell<Vec<String>>,
}

#[wasm_bindgen]
impl Basket {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn add(&self, sku: String) {
        self.skus.borrow_mut().push(sku);
    }

    /// Calls `listener` with each SKU. The listener may call back into this basket.
    #[wasm_bindgen(js_name = forEachSku)]
    pub fn for_each_sku(&self, listener: &js_sys::Function) -> Result<(), JsValue> {
        let skus = self.skus.borrow().clone();

        for sku in skus {
            listener.call1(&JsValue::NULL, &sku.into())?;
        }

        Ok(())
    }
}
```

An `async` constructor is deprecated and produces invalid TypeScript. Export an `async` associated
function such as `connect`.

## Closures

A `Closure` is valid only while Rust keeps it. Calling it afterwards throws
`closure invoked recursively or after being dropped`.

| Lifetime | Use |
|---|---|
| Called during the import only | `&mut dyn FnMut` parameter |
| Called exactly once | `Closure::once_into_js` |
| As long as an object | Store the `Closure` in it, and unregister the listener in `Drop` |
| Forever, created a bounded number of times | `forget`, which leaks |

```rust
use wasm_bindgen::prelude::*;
use web_sys::{Event, EventTarget};

/// Listens until dropped.
pub struct Listener {
    target: EventTarget,
    kind: &'static str,
    callback: Closure<dyn FnMut(Event)>,
}

impl Listener {
    pub fn new(
        target: EventTarget,
        kind: &'static str,
        handler: impl FnMut(Event) + 'static,
    ) -> Result<Self, JsValue> {
        let callback = Closure::<dyn FnMut(Event)>::new(handler);

        target.add_event_listener_with_callback(kind, callback.as_ref().unchecked_ref())?;

        Ok(Self {
            target,
            kind,
            callback,
        })
    }
}

impl Drop for Listener {
    fn drop(&mut self) {
        let callback = self.callback.as_ref().unchecked_ref();

        // Removal fails only for arguments that registration already accepted.
        let _ = self
            .target
            .remove_event_listener_with_callback(self.kind, callback);
    }
}
```

## Memory

- Arguments and results are copied. `&[u8]` is copied in, and `&mut [u8]` is copied back.
- `Uint8Array::view` aliases Rust memory without copying. Any allocation may grow memory and detach
  the view, leaving length 0; freeing the data leaves it dangling. Copy before calling anything else.
- The same applies in JavaScript to views on `memory.buffer`: recreate them after every call.
- Memory grows and never shrinks. A one-off peak stays until the instance is discarded, so process
  large data in chunks.
- Running out of memory traps the call.
- Crossing costs a conversion. Pass batches rather than calling once per item.
