# Build scripts and code generation

## build.rs

- Write to `OUT_DIR`; allow an explicit output override for checked-in output.
- No network. Vendor inputs into the repository, record source and SHA-256 in a lock file, and make
  generation read only vendored files.
- Emit `cargo::rerun-if-changed` for every input, including directories you scan.
- Make the generator a library with a builder (sources, filters, naming, output); keep `build.rs`
  and the CLI as thin front ends.
- Hash everything that affects the result, so unhashed inputs cannot change history silently.

```rust
fn main() {
    println!("cargo::rerun-if-changed=migrations");
}
```

## Generator design

- Separate front ends, a neutral intermediate representation, and emission.
- Unknown input keys fail with the offending path.
- Emit Rust items (struct literals), not embedded JSON or YAML strings.
- Hoist deeply nested literals into numbered functions. rustfmt can take minutes on deep nesting.
- Deduplicate only structurally identical types into a shared module and re-export under the
  user-facing paths.
- Sort output so it is deterministic.

## Checked-in generated code

- Mark generated files with a header; keep generated regions between markers in hand-editable files.
- Let a user eject a file by removing its header: generation leaves it alone and reports it.
  Overwriting edits needs confirmation.
- Provide `--check` and run it in CI, alongside real compile and test jobs.
- Scaffolded crates belong to the user after creation.
- Derive versions written into scaffolds from the real crate version; hardcoded ones go stale.
- Keep upstream spec fixes as overlay data with links, not hand edits to output.
