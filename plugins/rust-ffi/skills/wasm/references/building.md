# Building, loading, testing and size

Checked with wasm-bindgen 0.2.130 and wasm-pack 0.15.

## Build

- A library built with wasm-pack needs `crate-type = ["cdylib", "rlib"]`.
- Build with `wasm-pack build`, which builds the library only. Plain
  `cargo build --target wasm32-unknown-unknown` also compiles binaries and native-only code, and
  changing `default-members` to work around it affects everything else.
- The `wasm-bindgen` CLI and library schema versions must match exactly. wasm-pack fetches a
  matching CLI; pin both when calling it yourself.
- wasm-pack uses `wasm-opt` from `PATH`, otherwise downloads the latest release. Install a fixed
  version for reproducible builds.
- wasm-pack cannot override the npm package name; rewrite it afterwards if needed.

## Choose the target for the consumer

| `--target` | Consumer | Watch for |
|---|---|---|
| `bundler` (default) | A bundler resolving `.wasm` imports | Vite 8 builds it directly; Vite 7 fails without a plugin. Node 26 calls it experimental, and Bun 1.4 fails to load it |
| `web` | Browsers without bundler support | `await init()` first, or calls throw `Cannot read properties of undefined`. Under Node, pass the bytes to `init` |
| `nodejs` | Node and Bun | CommonJS, ready on `require` |

- Initialize once and share the promise. Server rendering that imports the package needs a target
  that loads on the server.
- Make sure the application bundles one copy of the package.
- Serve `.wasm` as `application/wasm` so it can compile while streaming.

## Test

Native `cargo test` covers logic that never calls JavaScript; anything that does panics with
`cannot call wasm-bindgen imported functions on non-wasm targets`.

```rust
use wasm_bindgen_test::wasm_bindgen_test;

#[wasm_bindgen_test]
fn parses_numbers() {
    assert_eq!("42".parse(), Ok(42));
}
```

```bash
wasm-pack test --node
wasm-pack test --headless --firefox
```

Browser runs need `wasm_bindgen_test::wasm_bindgen_test_configure!(run_in_browser);` in the test
file, and a file configured that way is skipped under Node.

With `cargo test` and `wasm-bindgen-test-runner` as the target runner, `-q` fails with
`unexpected argument '--quiet'`.

Also load the built package from JavaScript in each runtime you ship to.

## Size

Profiles belong in the workspace root, so they also affect native builds:

```toml
# Workspace root manifest.
[profile.release]
opt-level = "s"
lto = true
codegen-units = 1

# The WebAssembly crate's manifest.
[package.metadata.wasm-pack.profile.release]
wasm-opt = ["-Os"]
```

- Compare `s` with `z` and `3`; measure the compressed file.
- Every export and dependency is kept. Trim features, and enable only the `web-sys` features used.
- Generic and formatting code is a common source of size.
- Ship large optional functionality as a separate, lazily loaded package.
