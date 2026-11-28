# Exporting a C ABI

The base for C and for any language with a C foreign function interface, including Go and Java.

## Crate setup

```toml
[lib]
name = "counter"
crate-type = ["cdylib", "staticlib", "rlib"]
```

`cdylib` is loaded at runtime, `staticlib` is linked into the host, and `rlib` lets Rust tests use
the crate.

## Surface

```rust
use std::ffi::{CStr, CString, c_char};
use std::ptr;
use std::slice;

/// A running total. Foreign code only holds a pointer to it.
pub struct Counter {
    total: u64,
}

/// The outcome of a call.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CounterStatus {
    Ok,
    NullPointer,
    InvalidNumber,
    Overflow,
}

impl Counter {
    fn add(&mut self, value: u64) -> CounterStatus {
        let Some(total) = self.total.checked_add(value) else {
            return CounterStatus::Overflow;
        };

        self.total = total;

        CounterStatus::Ok
    }
}

/// Creates a counter. Release it with `counter_free`.
#[unsafe(no_mangle)]
pub extern "C" fn counter_new() -> *mut Counter {
    Box::into_raw(Box::new(Counter { total: 0 }))
}

/// Releases a counter. Null is ignored.
///
/// # Safety
///
/// `counter` must come from `counter_new` and must not be used afterwards.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn counter_free(counter: *mut Counter) {
    if counter.is_null() {
        return;
    }

    // SAFETY: the caller returns a pointer from `counter_new` exactly once.
    drop(unsafe { Box::from_raw(counter) });
}

/// Adds the decimal number written in `text`.
///
/// # Safety
///
/// `counter` must be null or live and not in use elsewhere. `text` must be null or NUL-terminated.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn counter_add(counter: *mut Counter, text: *const c_char) -> CounterStatus {
    // SAFETY: the caller guarantees a null or live, unshared counter.
    let Some(counter) = (unsafe { counter.as_mut() }) else {
        return CounterStatus::NullPointer;
    };

    if text.is_null() {
        return CounterStatus::NullPointer;
    }

    // SAFETY: `text` is not null and the caller guarantees NUL termination.
    let text = unsafe { CStr::from_ptr(text) };
    let Some(value) = text.to_str().ok().and_then(|text| text.parse().ok()) else {
        return CounterStatus::InvalidNumber;
    };

    counter.add(value)
}

/// Adds `length` values.
///
/// # Safety
///
/// `counter` must be null or live and not in use elsewhere. Unless `length` is zero, `values` must
/// be null or point to `length` initialized values.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn counter_add_all(
    counter: *mut Counter,
    values: *const u64,
    length: usize,
) -> CounterStatus {
    // SAFETY: the caller guarantees a null or live, unshared counter.
    let Some(counter) = (unsafe { counter.as_mut() }) else {
        return CounterStatus::NullPointer;
    };

    if length == 0 {
        return CounterStatus::Ok;
    }

    if values.is_null() {
        return CounterStatus::NullPointer;
    }

    // SAFETY: `values` is not null and the caller guarantees `length` initialized values.
    let values = unsafe { slice::from_raw_parts(values, length) };

    for &value in values {
        let status = counter.add(value);

        if status != CounterStatus::Ok {
            return status;
        }
    }

    CounterStatus::Ok
}

/// Describes the counter, or returns null. Release the text with `counter_string_free`.
///
/// # Safety
///
/// `counter` must be null or live.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn counter_describe(counter: *const Counter) -> *mut c_char {
    // SAFETY: the caller guarantees a null or live counter.
    let Some(counter) = (unsafe { counter.as_ref() }) else {
        return ptr::null_mut();
    };

    CString::new(format!("total={}", counter.total)).map_or(ptr::null_mut(), CString::into_raw)
}

/// Releases text returned by this library. Null is ignored.
///
/// # Safety
///
/// `text` must come from `counter_describe` and must not be used afterwards.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn counter_string_free(text: *mut c_char) {
    if text.is_null() {
        return;
    }

    // SAFETY: the caller returns a pointer from `CString::into_raw` exactly once.
    drop(unsafe { CString::from_raw(text) });
}
```

## Rules

- Edition 2024 spells it `#[unsafe(no_mangle)]` and `unsafe extern "C" { .. }`.
- A function that dereferences a caller's pointer is `unsafe` and documents `# Safety`.
- Hand out opaque pointers. The side that allocates also frees, with one release function per kind.
- Check for null. `slice::from_raw_parts` needs a non-null pointer even for length zero.
- Never receive a Rust `enum` or `bool` from foreign code; an unexpected value is undefined
  behaviour. Receive an integer and convert it.
- Pass text as NUL-terminated or as pointer and length, and validate UTF-8.
- Use `#[repr(C)]` for shared structs and fixed-width integers.
- Prefix every exported name; C has one namespace.
- State which functions are thread-safe. The compiler cannot check callers.
- Callbacks take a function pointer and a `void *` context. Document the calling thread and how
  long both must stay valid.
- Add functions rather than changing signatures, and export a version number.

## Panics

A panic that reaches an `extern "C"` boundary aborts the whole process. Return errors instead. Use
`extern "C-unwind"` only when the other side is built to unwind. If the host must survive a panic,
that needs `catch_unwind` at the boundary, an exception to the core rule: ask first.

## Header

Generate it with cbindgen from `cbindgen.toml`:

```toml
language = "C"
include_guard = "COUNTER_H"

[enum]
prefix_with_name = true
```

```bash
cbindgen --config cbindgen.toml --output target/include/counter.h
```

Generate it as a build step into a build directory; commit it only when asked. Without
`prefix_with_name`, variants such as `Ok` collide in C.

## Using it from C

```c
#include <inttypes.h>
#include <stdio.h>

#include "counter.h"

int main(void) {
    Counter *counter = counter_new();
    const uint64_t values[] = {1, 2};

    if (counter_add(counter, "39") != CounterStatus_Ok ||
        counter_add_all(counter, values, 2) != CounterStatus_Ok) {
        counter_free(counter);
        return 1;
    }

    char *text = counter_describe(counter);

    puts(text);
    counter_string_free(text);
    counter_free(counter);

    return 0;
}
```

## Testing

Call the exported functions from Rust tests, including null and invalid input, and run them under
Miri where possible. Then compile and run a real foreign caller in CI.
