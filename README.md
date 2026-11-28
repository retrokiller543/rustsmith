# rustsmith

A Claude Code plugin marketplace with house rules, patterns and pitfalls for working in Rust.

## Install

```bash
claude plugin marketplace add retrokiller543/rustsmith
claude plugin install rust-core@rustsmith
```

Add the optional plugins where you need them. Each one installs `rust-core` as a dependency:

```bash
claude plugin install rust-ffi@rustsmith
claude plugin install rust-macros@rustsmith
claude plugin install rust-project@rustsmith
claude plugin install rust-serialization@rustsmith
```

To enable a plugin for one project only, pass `--scope project`.

The repository is private, so git needs credentials that can read it. To pick up new commits:

```bash
claude plugin marketplace update rustsmith
claude plugin update rust-core@rustsmith
```

Run the second command for each installed plugin. No `version` is set, so every commit counts as an
update.

## Skills

| Skill | Loaded when |
|---|---|
| `rust-core:rust` | any Rust work (a session hook asks for it inside Rust projects) |
| `rust-core:borrowing` | lifetimes, borrow errors, sharing borrowed data, zero-copy |
| `rust-core:async` | futures, Tokio, tasks, cancellation, async traits, streams |
| `rust-core:sync-concurrency` | threads, locks, atomics, channels, rayon |
| `rust-core:testing` | tests, nextest, trybuild, snapshots, containers |
| `rust-ffi:ffi` | C, C++, Python, JavaScript, Java, Go and UniFFI bindings in both directions |
| `rust-ffi:wasm` | WebAssembly and TypeScript bindings, boundary pitfalls, two-target crates |
| `rust-macros:proc-macros` | proc macros, `macro_rules!`, link-time registration |
| `rust-project:workspace` | Cargo workspaces, features, build scripts, generated code |
| `rust-project:release` | release-plz, publishing, CI, packaging |
| `rust-project:benchmarking` | Criterion, profiling, optimization |
| `rust-serialization:serialization` | serde, choosing data formats, compatibility, decimals |

## Layout

```text
.claude-plugin/marketplace.json
plugins/<plugin>/
  .claude-plugin/plugin.json
  skills/<name>/SKILL.md  short rules and routing
  skills/<name>/references/*.md
plugins/rust-core/hooks/  session-start reminder for Rust projects
```

## Editing

- Core rules that always apply go in `plugins/rust-core/skills/rust/SKILL.md`; keep it short. Detail
  goes in `references/`. Niche topics get their own skill.
- `rust-core` holds everyday Rust and works alone. When it names an optional skill, make clear that
  the skill may be absent.
- Every other plugin declares `rust-core` as a dependency. Across plugins, name the skill; relative
  links cannot reach another plugin.
- Write rules that hold for any Rust project. No project names, hosts, internal details or terms
  that only make sense in one codebase.
- Date or version-qualify anything observed with a particular tool release.
- Rust examples follow the plugin's own style and must compile.
- Check manifests with `claude plugin validate .` and `claude plugin validate plugins/<plugin>`. The
  missing-version warning is intentional.

## Provenance

Distilled from accumulated coding-agent memory and an existing Rust style guide. The base rules are
the [Google Rust Style Guide](https://google.github.io/styleguide/rustguide.html) (CC BY 3.0); these
references override it where they say otherwise. The rules reflect the owner's preferences, and a
repository's own instructions override them.
