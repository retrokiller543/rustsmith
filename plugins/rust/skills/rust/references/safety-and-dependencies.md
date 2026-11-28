# Dependencies, TLS and unsafe

## Adding a dependency

- Ask explicitly before adding one: say which crate, which features and why, and wait for the answer.
- Check what it pulls in with `cargo tree`, then run `cargo deny check`.
- Check build scripts and bundled assets; some UI and TLS crates bring a heavy native or download
  step.
- Do not remove a dependency only because it looks unused. It may be staged for planned work; ask.
- Safe code matters more than a short dependency list. `pin-project-lite` is better than handwritten
  pin projection.

## cargo-deny

Check every dependency change against the project's policy: advisories, licences, bans and sources.

- If there is no `deny.toml`, propose one (`cargo deny init` writes a template) and ask before
  adding it. If the tool is missing, ask before installing it.
- Do not widen the policy to make a check pass. A new licence, ignored advisory or extra source is
  the owner's decision; report the failure and ask.
- Run it in CI as well.

A starting `deny.toml`. The licence list is an example; use the project's own.

```toml
[advisories]
yanked = "deny"

[licenses]
allow = ["MIT", "Apache-2.0", "Unicode-3.0"]
private = { ignore = true }

[bans]
multiple-versions = "warn"
wildcards = "deny"
allow-wildcard-paths = true

[sources]
unknown-registry = "deny"
unknown-git = "deny"
```

## TLS

- When several crates pull in rustls with different providers, install one process-wide
  `CryptoProvider` in `main` before any TLS use.
- When native build requirements matter, such as cross-compiling, prefer `ring`, which needs less
  than `aws-lc-rs`, and use one provider throughout the project.

## Unsafe

Workspace lints:

```toml
[workspace.lints.rust]
unsafe_code = "warn"

[workspace.lints.clippy]
undocumented_unsafe_blocks = "deny"
```

- First look for a safe wrapper crate or a checked API (`str::from_utf8`, not the unchecked form).
- Put `#[allow(unsafe_code)]` on the narrowest item.
- Keep unsafe behind a safe abstraction, separate from business logic. Platform FFI belongs in a
  small dedicated module or crate.
- Write a `SAFETY:` note for every block, and test every `unsafe impl Send` or `Sync` thoroughly.
- Justify the use of unsafe at all: why no safe form works and, if the reason is speed, which
  benchmarks show it.
- Before changing existing unsafe sites, audit and report them.

## Before `main`

Do not run code before `main`. Prefer `linkme` over constructor-based registration.

## Do not hand-roll

Use a maintained crate for encodings and formats (base64, hex, protocol grammars). Before choosing
one, check that it is maintained, that its pinned transitive versions are acceptable, and that it
does not insist on owning resources you need to control, such as connections.
