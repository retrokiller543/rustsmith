# Cargo features

## Features are additive

Any crate in the graph can switch a feature on, and everyone sees it.

- Enabling a feature must not remove or change behaviour others rely on. Watch serde-related
  features in particular.
- For two variants that cannot coexist, guard them:
  `cfg(all(feature = "standard", not(feature = "experimental")))`, or reject the combination with
  `compile_error!`. `--all-features` is then invalid: list each valid combination.
- When `sync` and `async` can both be enabled, expose them as modules with matching names; re-export
  at the root only when exactly one is on. Libraries import the mode module.

## Facade crates

```toml
[dependencies]
myproject-http = { workspace = true, optional = true }
myproject-rpc = { workspace = true, optional = true }

[features]
default = []
http = ["dep:myproject-http"]
rpc = ["dep:myproject-rpc"]
uuid = ["myproject-http?/uuid", "myproject-rpc?/uuid"]
```

- `dep?/feature` forwards a feature only if the dependency is already enabled, so cross-cutting
  features do not activate protocols.
- A facade feature enables the matching local feature **and** the dependency's. Missing one makes
  code and tests silently compile out.
- Compile optional functionality only when requested, gating the `mod` item.
- Defaults stay minimal; async support and runtime dispatch are opt-in.
- Keep independent axes (version, API group, stability) as separate features. Put prerelease APIs
  behind their own flags.

## Targets

Platform differences are `cfg` on the target, with target-specific dependency tables, not features:

```toml
[target.'cfg(not(target_family = "wasm"))'.dependencies]
tower-http = { workspace = true }
```

## Verification

- Check `--no-default-features`, each facade feature alone, each crate alone, and all features where
  valid.
- On very large matrices, check one representative combination per commit and the whole matrix when
  the set changes.
- `cargo doc --all-features` builds the library only: features supplied by a dev-dependency are
  absent.
- Test that generated or hand-maintained feature tables match what exists.
