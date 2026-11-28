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
- Check macro output both through a facade crate and through the direct crate.

## insta

Snapshot rendered output such as SQL, generated code and CLI output. Review every changed snapshot;
do not accept them in bulk.

## Pinned digests

For checksums and canonical encodings, assert the literal digest. A failing assertion means
compatibility broke: change the format version, or declare the break if the format never shipped.
Do not just update the expected value.

## Resource contracts

- Assert allocation counts with a crate such as `allocation-counter` when allocations are part of
  the contract. These are deterministic and safe to run anywhere, unlike timing benchmarks.
- For generated code checked into the repository, add a `--check` mode that fails on drift. A drift
  check is not a compile or test job; keep those too.
