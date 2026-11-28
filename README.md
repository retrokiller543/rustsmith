# rustsmith

A Claude Code plugin marketplace with one plugin, `rust`: house rules, patterns and pitfalls for
working in Rust.

## Install

```bash
claude plugin marketplace add retrokiller543/rustsmith
claude plugin install rust@rustsmith
```

The repository is private, so git needs credentials that can read it. To pick up new commits:

```bash
claude plugin marketplace update rustsmith
claude plugin update rust@rustsmith
```

No `version` is set, so every commit counts as an update.

## Skills

| Skill | Loaded when |
|---|---|
| `rust:rust` | any Rust work (a session hook asks for it inside Rust projects) |
| `rust:testing` | tests, nextest, trybuild, snapshots |
| `rust:proc-macros` | proc macros, `macro_rules!`, link-time registration |
| `rust:workspace` | Cargo workspaces, features, build scripts, code generation |
| `rust:benchmarking` | Criterion, profiling, optimization |
| `rust:release` | release-plz, publishing, CI, packaging |
| `rust:wasm` | WebAssembly and TypeScript bindings |
| `rust:ffi` | UniFFI and other language boundaries |

## Layout

```text
.claude-plugin/marketplace.json
plugins/rust/
  .claude-plugin/plugin.json
  hooks/                  session-start reminder for Rust projects
  skills/<name>/SKILL.md  short rules and routing
  skills/<name>/references/*.md
```

## Editing

- Core rules that always apply go in `skills/rust/SKILL.md`; keep it short. Detail goes in
  `references/`. Niche topics get their own skill.
- Write rules that hold across repositories. No project names, hosts or internal details.
- Date or version-qualify anything observed with a particular tool release.
- Rust examples follow the plugin's own style and must compile.
- Check manifests with `claude plugin validate .` and `claude plugin validate plugins/rust`. The
  missing-version warning is intentional.

## Provenance

Distilled from accumulated coding-agent memory, an existing Rust style guide and the
[Google Rust Style Guide](https://google.github.io/styleguide/rustguide.html) (platform-specific Chromium and Fuchsia rules
left out; restated in other words from the original, which Google publishes under CC BY 3.0). The rules reflect the owner's preferences; a repository's
own instructions override them.
