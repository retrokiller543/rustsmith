# Platform limits and one crate for two targets

## What `wasm32-unknown-unknown` lacks

These compile and then fail at runtime:

| Call | At runtime | Instead |
|---|---|---|
| `Instant::now`, `SystemTime::now` | Panic | `web-time` |
| `tokio::time::sleep` | Panic, so the promise never settles | A JavaScript timer |
| `std::thread::spawn` | Panic | `spawn_local`, or a web worker |
| `std::fs`, sockets | An "unsupported" error | Browser APIs |
| `println!`, `eprintln!` | Output discarded | `web_sys::console`, or a `tracing` or `log` bridge |

Randomness fails at build time until a JavaScript source is enabled: feature `wasm_js` for
`getrandom` 0.4, and `js` for `uuid`.

- Everything runs on one thread. Long computation freezes the page, and blocking on a future never
  completes. Move heavy work to a web worker.
- Shared-memory threads need nightly, atomics and cross-origin isolation headers.
- Link-time registries such as `linkme` do not work. Check each dependency.
- Every C dependency needs a WebAssembly-capable C toolchain; an undefined symbol fails the link.
- `web_sys::WebSocket::new(url)` sends no subprotocol; use the protocol constructor, or do not
  require one server-side.
- WASI targets (`wasm32-wasip*`) are different platforms with their own limits.

## One crate, two targets

- Gate on the target, not on a Cargo feature. `target_family = "wasm"` includes WASI; add
  `target_os = "unknown"` to select the browser-style target.
- Put native-only dependencies in a target table so they leave the wasm graph:

```toml
[target.'cfg(not(target_family = "wasm"))'.dependencies]
tokio = { version = "1", features = ["full"] }

[target.'cfg(all(target_family = "wasm", target_os = "unknown"))'.dependencies]
getrandom = { version = "0.4", features = ["wasm_js"] }
uuid = { version = "1", features = ["v4", "js"] }
web-time = "1"
```

- Gate unsupported code out so every feature combination still compiles for wasm.
- Keep types shared with the browser free of server-only dependencies.
- JavaScript futures are not `Send`. Abstract spawning and relax the bound on wasm:

```rust
#[cfg(not(target_family = "wasm"))]
pub trait MaybeSend: Send {}

#[cfg(not(target_family = "wasm"))]
impl<T: Send> MaybeSend for T {}

#[cfg(target_family = "wasm")]
pub trait MaybeSend {}

#[cfg(target_family = "wasm")]
impl<T> MaybeSend for T {}
```
