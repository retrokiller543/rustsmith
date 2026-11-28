# Build scripts and generated code

## Where output goes

- Write generated files to `OUT_DIR`, and include them from there.
- Never write into the source tree.
- Do not vendor or commit generated files or downloaded inputs unless told to.

`build.rs`:

```rust
use std::env;
use std::fs;
use std::io;
use std::path::PathBuf;

fn main() -> io::Result<()> {
    println!("cargo::rerun-if-changed=words.txt");

    let out_dir = PathBuf::from(env::var_os("OUT_DIR").ok_or(io::ErrorKind::NotFound)?);
    let text = fs::read_to_string("words.txt")?;
    let words: Vec<&str> = text.lines().collect();

    fs::write(
        out_dir.join("words.rs"),
        format!("pub const WORDS: &[&str] = &{words:?};\n"),
    )
}
```

In the crate:

```rust
mod words {
    include!(concat!(env!("OUT_DIR"), "/words.rs"));
}

pub fn is_known(word: &str) -> bool {
    words::WORDS.contains(&word)
}
```

## Rules

- Emit `cargo::rerun-if-changed` for every input, including directories you scan, and
  `cargo::rerun-if-env-changed` for variables you read. Once one is emitted, Cargo no longer reruns
  on other changes.
- No network access.
- Same input, same output: sort collections, and leave out timestamps and absolute paths.
- Fail with a message naming the offending file and key.
- Declare custom cfgs with `cargo::rustc-check-cfg`.
- Read the target from `CARGO_CFG_TARGET_*`; `cfg!` in a build script describes the host.
- Keep the script thin. Put a substantial generator in a library crate under
  `[build-dependencies]`, where it can be tested.
- Emit Rust items rather than embedded data strings parsed at runtime.

## When generated code is committed on request

- Mark each file as generated and say how to regenerate it.
- Generate it with an explicit command, not as a side effect of building.
- Add a check mode that fails when the files are out of date, and run it in CI beside the compile
  and test jobs.
- Do not edit the output by hand.
