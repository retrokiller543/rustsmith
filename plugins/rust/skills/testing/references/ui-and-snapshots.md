# Compile-fail, snapshot and digest tests

## trybuild

Use it for proc-macro diagnostics and compile-time guarantees.

```rust
#[test]
fn ui() {
    let cases = trybuild::TestCases::new();

    cases.compile_fail("tests/ui/*.rs");
}
```

- Compiler diagnostics change between toolchains. Pin `.stderr` files to one version (usually the
  MSRV) and exclude these tests elsewhere, for example `cargo nextest run -E 'not test(=ui)'` on
  nightly.
- Test the invalid combinations are rejected **and** the valid ones compile.
- If a facade crate re-exports the macro, check it through the facade and directly.

## insta

Snapshot rendered output such as SQL, generated code and CLI output. Review every changed snapshot;
do not accept them in bulk. Redact timestamps, random ids and personal data.

## Pinned digests

For checksums and canonical encodings, assert the literal digest. A failing assertion means
compatibility broke: version the format, or declare the break if nothing has been released with it.
Do not just update the expected value.

## Resource contracts

Assert allocation counts with a crate such as `allocation-counter` when allocations are part of the
contract. These are deterministic and safe to run anywhere, unlike timing benchmarks.
