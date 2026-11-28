---
name: wasm
description: Use when calling Rust from JavaScript or TypeScript through WebAssembly, writing wasm-bindgen or tsify bindings, building with wasm-pack, keeping a crate working on native and wasm32 targets, or debugging errors such as RuntimeError unreachable, null pointer passed to rust, recursive use of an object, closure invoked after being dropped, or a promise that never resolves.
---

# Rust and WebAssembly

The bindings are short to write. The failures are at the boundary and mostly appear only at runtime.

## Symptoms

| Symptom | Likely cause | Reference |
|---|---|---|
| `RuntimeError: unreachable` | A panic, or out of memory | [failures.md](references/failures.md) |
| A promise never resolves | A panic in an `async` export | [failures.md](references/failures.md) |
| `recursive use of an object` | Reentrant callback, pending future, or an earlier panic or exception | [ownership.md](references/ownership.md) |
| `null pointer passed to rust` | Handle freed or passed by value | [ownership.md](references/ownership.md) |
| `closure invoked ... after being dropped` | Rust dropped the `Closure` | [ownership.md](references/ownership.md) |
| `{"__wbg_ptr": ..}` | A handle treated as data | [ownership.md](references/ownership.md) |
| `expected instance of ..` | Two copies of the package | [ownership.md](references/ownership.md) |
| Wrong numbers, `false`, or out of bounds | Unchecked argument coercion | [values.md](references/values.md) |
| Empty objects, missing fields, large integer errors | serde defaults | [values.md](references/values.md) |
| An enum comes back as another variant | Untagged union | [values.md](references/values.md) |
| Values disagree with the `.d.ts`, or large integers round | tsify features and attributes | [values.md](references/values.md) |
| `Promise<Page>` without type arguments | tsify generics | [values.md](references/values.md) |
| Panic on time, silent logs, randomness build error | Platform limits | [platform.md](references/platform.md) |
| Calls fail before init, or the bundler rejects `.wasm` | Wrong build target | [building.md](references/building.md) |

## Rules

- Treat every argument as untrusted: types are not enforced at runtime.
- Return `Result<T, JsError>` for anything a caller can cause. A panic leaves the instance corrupt.
- Declare imports that can throw with `catch`.
- Export `&self` methods over interior state; hold no borrow across an `await` or a JavaScript call.
- Prefer plain serde values; export a struct handle only for state that must stay in Rust, and free
  it.
- Pass `Ts<T>`, not the deprecated tsify ABI attributes.
- Keep logic free of binding types so native tests cover it.
- Pass batches, not one item per call.

## Verification

- Build for wasm; a native build proves nothing about it.
- Run the built package from JavaScript, including invalid input and error paths.
- Read the generated `.d.ts`.
- Adding a binding crate or tool needs approval. Prefer published releases over a git workaround.

## References

| Need | File |
|---|---|
| Types, errors, serde, TypeScript | [values.md](references/values.md) |
| Handles, borrows, closures, memory | [ownership.md](references/ownership.md) |
| Panics, exceptions, recovery | [failures.md](references/failures.md) |
| Missing platform features, two-target crates | [platform.md](references/platform.md) |
| Targets, bundlers, testing, size | [building.md](references/building.md) |
