---
name: workspace
description: Use when creating or restructuring a Cargo workspace or crate, editing Cargo.toml dependencies, features or lints, splitting crates, designing a facade crate, writing build.rs or code generators, or diagnosing feature unification, target directory or build problems.
---

# Cargo workspaces

## Layout

```text
Cargo.toml              root package = facade, plus [workspace]
crates/<area>/          package <project>-<area>
examples/
.cargo/config.toml      aliases for gate commands
```

```toml
[workspace]
members = ["crates/*"]
resolver = "3"

[workspace.package]
edition = "2024"

[workspace.dependencies]
serde = { version = "1", features = ["derive"] }
myproject-core = { path = "crates/core", version = "0.1.0" }

[workspace.lints.rust]
unsafe_code = "warn"

[workspace.lints.clippy]
undocumented_unsafe_blocks = "deny"
```

Member:

```toml
[package]
name = "myproject-http"
version = "0.1.0"
edition.workspace = true

[dependencies]
serde.workspace = true
myproject-core.workspace = true

[lints]
workspace = true
```

## Rules

- Declare dependencies in `[workspace.dependencies]`; write `dep.workspace = true`, using table form
  only to override or add features.
- Give internal crates both `path` and `version`, so they can be published. Pin `=x.y.z` where
  macros emit paths into another crate's hidden API.
- One responsibility per crate, dependencies pointing downward. Shared types in a types or core
  crate, wire types in a protocol crate.
- Keep optional and provider-specific code out of the facade's core. Enforce important boundaries
  with a check.
- Each crate has a `//!` overview and a README: Role, Usage, Internal role, Feature flags. Add them
  with the crate.
- Platform code lives in `os/unix.rs` and `os/windows.rs` style modules.
- Commit `Cargo.lock`. Set `rust-version` and test it.
- Add a `.cargo/config.toml` alias for the exact lint gate so people and CI run the same command.
- A typical application split is an `app` binary crate for wiring and a `db` crate for entities and
  repositories.

## Dependencies on unreleased code

- Pin git dependencies to a `rev`. A crate with a git-only dependency cannot be published.
- Never commit a local `[patch]` used to build against unreleased work.
- Do not commit incidental lockfile re-resolution.

## Build problems

| Symptom | Check |
|---|---|
| sccache "failed to parse process output" or exit 101 | Free disk space before blaming the code or removing the wrapper |
| Tests pass but run another checkout's code | Do not share `CARGO_TARGET_DIR` or `build-dir` between worktrees (observed on Cargo 1.99) |
| Public rename breaks only in CI | A crate excluded from the workspace has its own lockfile; check it separately |
| Behaviour differs between a crate test and the binary | Feature unification |
| Target directory fills the disk | Check size before heavy runs; ask before `cargo clean` |
| Config file changes ignored by a build | Missing rebuild tracking in a macro or build script |

Use `cargo check -p <crate>` for fast iteration; run the full gate before finishing. Keep an
existing `RUSTC_WRAPPER`.

## References

| Task | File |
|---|---|
| Features, facades, optional and mutually exclusive features | [references/features.md](references/features.md) |
| `build.rs`, code generation, checked-in generated code | [references/codegen.md](references/codegen.md) |
