# Binaries: CLI, config, logging, processes

## CLI

Use clap's derive API for the whole entry point, including the first dispatch. Do not hand-roll
`std::env::args()` checks.

```rust
use clap::{Parser, Subcommand};

/// The command line; no subcommand runs the default action.
#[derive(Debug, Parser)]
pub struct Cli {
    #[command(subcommand)]
    pub command: Option<Command>,
}

/// Named actions.
#[derive(Debug, Subcommand)]
pub enum Command {
    Migrate,
}
```

Behave correctly when stdin or stdout is redirected or there is no terminal.

## Configuration

- One source of truth: change or rely on the configured default instead of hardcoding the value
  where it is used. Environment overrides keep working.
- Parse into typed structs. Use closed enums for keys that need matching code, so an unknown value
  fails at load instead of being silently ignored.
- Make a reload transactional: deserialize the proposal, validate it, then swap; any failure keeps
  the old values.

## Logging

Default to `info` when the environment sets no filter. `EnvFilter::default()` and a bare
`fmt::init()` do not.

```rust
use tracing_subscriber::EnvFilter;

pub fn init_tracing() {
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));

    tracing_subscriber::fmt().with_env_filter(filter).init();
}
```

- Libraries log with an explicit target (`target: "mycrate::config"`) so users can filter by area.
- Use spans with fields and a request or connection id; `trace`/`debug` for flow, `warn`/`error`
  for failures.
- Never log personal data, tokens or passcodes. Internal ids and counts are fine.

## Secrets and child processes

- Never put a secret in argv. Use stdin, or a private temporary file named in the configuration.
- Do not pass secrets down to child processes you do not need to.
- Decide deliberately which environment variables a child inherits. Strip only the ones your own
  options replace; stripping a variable such as `KUBECONFIG` silently retargets the tool.
- Never execute a discovered binary implicitly (for listing or help). Refuse executables that
  others can replace, checking ancestor directories too.
- When unpacking archives, reject entries that escape the destination, including through existing
  symlinks.
- Verify downloads by checksum, restrict redirects to HTTPS, and use `cargo install --locked` with
  a pinned version.
