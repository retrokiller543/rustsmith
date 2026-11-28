# Link-time registration

Macros can register items into a distributed slice that the application reads at startup, with no
central list and no code before `main`. Prefer `linkme`; `inventory` relies on constructors.

## Design

- Route all registration through one backend abstraction. No direct `linkme` or `inventory` use
  elsewhere.
- Emit each descriptor once as a shared `const`, used by the slice static and any trait impl.
- Slices cannot hold generic items. Erase the type (a constructor or `Box<dyn Any>`) and downcast
  in the owner.
- Slice order is unspecified. Where order matters, record an ordinal and sort on read.
- Registration is for descriptors, not for discovering application entry points. Reject duplicates
  explicitly.
- Offer manual registration beside automatic discovery.

## Linker traps

| Symptom | Cause | Fix |
|---|---|---|
| Registrations from a library are missing in a binary or test | The linker dropped objects the consumer never references; a path or `type_name` use may not count | `extern crate my_lib;` in the consuming binary or test; keep registered items in `lib.rs` and bootstrap in `main.rs` |
| Components whose types are never named disappear | Same | Reference them from a `link()` function called by `main` |
| macOS linking aborts with many distributed slices (observed near 255 custom sections) | Mach-O section limit in `ld-prime` | Prefer a few typed global slices over one per type; otherwise `-Wl,-ld_classic`, or an `inventory` backend on Apple targets |
| Nothing registers on wasm | `linkme` does not support it | Gate the registry off wasm, or provide another backend |

Backend selection made with `cfg!` inside a proc macro reflects the host. Cross-compiling needs an
explicit override.
