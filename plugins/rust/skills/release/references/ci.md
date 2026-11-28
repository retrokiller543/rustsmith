# CI, cross-compiling and packaging

## Gates

| Job | Command or check |
|---|---|
| Format | `cargo fmt --all -- --check` |
| Lint | `cargo clippy --workspace --all-targets --all-features -- -D warnings` |
| Tests | `cargo nextest run`, then `cargo test --doc` |
| Docs | `RUSTDOCFLAGS="-D warnings" cargo doc --workspace --no-deps` |
| Toolchains | MSRV and, if useful, nightly |
| Features | no-default, each feature, each crate |
| Dependency policy | `cargo deny check` |
| Drift | the generator's check mode, if generated code is committed |

- CI calls the repository's recipes, so local and CI commands match.
- Ensure CI also compiles examples and excluded workspaces; run benchmarks only where the runner is
  stable.
- Skipping unrelated jobs is fine; a skipped job must not look like a passed check.

## Images and runners

- Bake tools into a digest-pinned image; fetch crates per job. Smoke-test that the image builds and
  tests as a non-root user.
- Hosted builders may not understand channel names. Pin an explicit toolchain version where the
  platform requires it.
- Size jobs to the runner; keep heavy builds off small architectures.

## Cross-compiling and packaging

- `cargo-zigbuild` builds static musl binaries for x86_64 and aarch64. A "native" musl build may
  need the C compiler pointed at zig explicitly.
- Smoke-test each architecture on real hardware before publishing.
- Avoid dependencies with C builds when cross-compiling matters (for example prefer `ring`).
- Build several Linux package formats from one tool and config (nfpm) and one prebuilt binary.
- `cargo-dist` hosting, CI and installers assume GitHub; on other forges upload its archives through
  the forge API.
- Do not require install hooks in packages.

## Verification before relying on it

A release workflow that has never run is untested. Say so until it has published once.
