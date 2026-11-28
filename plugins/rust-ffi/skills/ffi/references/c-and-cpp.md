# Calling C, and working with C++

To export Rust to C, see [c-abi.md](c-abi.md).

## Calling C

- Look for a maintained `-sys` crate or safe wrapper first.
- Generate declarations with bindgen from `build.rs` into `OUT_DIR`; compile bundled C sources with
  the `cc` crate.
- Keep raw declarations in a `-sys` crate with the `links` key, and the safe API in another.

```rust
use std::ffi::{CStr, c_char};

unsafe extern "C" {
    safe fn abs(value: i32) -> i32;
    fn strlen(text: *const c_char) -> usize;
}

pub fn magnitude(value: i16) -> i32 {
    abs(i32::from(value))
}

pub fn c_length(text: &CStr) -> usize {
    // SAFETY: a `CStr` is always NUL-terminated.
    unsafe { strlen(text.as_ptr()) }
}
```

- Mark a declaration `safe` only if every argument value is valid. Check the signature against the
  header; a wrong one is undefined behaviour.
- Wrap each handle in a type whose `Drop` releases it.
- A raw pointer makes the wrapper neither `Send` nor `Sync`. Add those only when the library
  documents thread safety.
- Turn return codes into typed errors immediately, before another call overwrites `errno`.

## C++

| Situation | Use |
|---|---|
| Rust and C++ calling each other | `cxx`: a declared bridge, checked on both sides |
| A large existing C++ API | `autocxx`, or a thin C wrapper plus bindgen |
| A few functions | A C ABI |

`Cargo.toml`, for a library that a C++ build links:

```toml
[lib]
name = "text"
crate-type = ["staticlib"]

[dependencies]
cxx = "1"

[build-dependencies]
cxx-build = "1"
```

`src/lib.rs`:

```rust
#[cxx::bridge(namespace = "text")]
mod ffi {
    extern "Rust" {
        fn word_count(text: &str) -> usize;
    }
}

fn word_count(text: &str) -> usize {
    text.split_whitespace().count()
}
```

`build.rs`, with `cxx-build` as a build dependency:

```rust
fn main() {
    println!("cargo::rerun-if-changed=src/lib.rs");

    cxx_build::bridge("src/lib.rs").compile("text-bridge");
}
```

C++ includes the generated header as `<crate-name>/src/lib.rs.h`, found under `target/cxxbridge`,
links the static library and calls `text::word_count`.

- A C++ exception becomes an `Err` only for a bridge function declared to return `Result`.
- Keep `cxx` and `cxx-build` on the same version.
