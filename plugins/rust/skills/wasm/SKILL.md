---
name: wasm
description: Use when compiling Rust to WebAssembly, writing wasm-bindgen or tsify bindings, building with wasm-pack, generating TypeScript clients, or keeping a crate working on both native and wasm32 targets.
---

# Rust and WebAssembly

## One crate, two targets

- Gate on the target (`cfg(target_family = "wasm")`), not on a Cargo feature.
- Put native-only dependencies (servers, `uuid` with system randomness, `tower-http`) in the
  `cfg(not(target_family = "wasm"))` dependency table, so they leave the wasm graph.
- Gate unsupported server code out so every feature combination still compiles for wasm.
- Decouple generated client types from server types, so clients compile without the server stack.
- Abstract spawning (`tokio::spawn` natively, `wasm_bindgen_futures::spawn_local` on wasm) and
  relax `Send` bounds with `MaybeSend`-style traits.
- Tokio timers and `linkme` registries do not work in the browser. Check each dependency.

## Building

- A library built with wasm-pack needs `crate-type = ["cdylib", "rlib"]`.
- Build with `wasm-pack build`, which builds the library only. Plain
  `cargo build --target wasm32-unknown-unknown` also compiles binaries and native-only code, and
  changing `default-members` to work around it affects everything else.
- wasm-pack cannot override the npm package name; rewrite it afterwards if needed.
- Verify with an actual wasm build, then read the generated `.d.ts`.

## Bindings

- Generic return types can lose their arguments in generated TypeScript (seen with tsify 0.5:
  `Promise<Paginated>`). Wrap each returned concrete instantiation in a named
  `#[serde(transparent)]` newtype; the wire JSON is unchanged. Request bodies are unaffected.
- Generated code that names `wasm_bindgen` or `tsify` by absolute path requires users to depend on
  them directly.
- When a struct is renamed with `js_name`, its other `impl` blocks need `js_class`.
- Generic or borrowing types usually cannot be exported. Bind owned types; `Cow<'a, T>` decodes,
  `&'a str` does not.
- Keep internal documentation off exported items; it appears in users' `.d.ts`.
- Keep DTOs plain data. Offer computations as standalone functions, passing decimals as strings and
  returning `Option` for invalid input.
- Ship large optional functionality as a separate, lazily loaded package.
- Prefer published releases over a git ABI workaround.

## Browser limits

- `web_sys::WebSocket::new(url)` sends no subprotocol; use the protocol constructor, or do not
  require one server-side.
- Cookies and connection pools are shared only if clients share one connection object.
