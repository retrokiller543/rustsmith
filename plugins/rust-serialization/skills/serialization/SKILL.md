---
name: serialization
description: Use when choosing or using a data format in Rust - serde derives and attributes, JSON, TOML, YAML, CSV, MessagePack, CBOR, postcard, bitcode, borsh, protobuf, FlatBuffers, Cap'n Proto, rkyv, zerocopy, wire or persisted format compatibility, custom Serialize impls, or decimals and money.
---

# Serialization

## Choosing a format

Ask first: who reads it, must old data stay readable, is the input trusted, and do size or decode
speed matter?

| Situation | Format | Crate |
|---|---|---|
| HTTP APIs, anything people or other languages inspect | JSON | `serde_json` |
| Configuration people edit | TOML | `toml` |
| YAML required by an existing tool | YAML | see [text formats](references/text-formats.md) |
| Tabular import and export | CSV | `csv` |
| Compact and self-describing, schema-flexible | MessagePack or CBOR | `rmp-serde`, `ciborium` |
| Small messages between Rust programs, embedded | postcard | `postcard` |
| Smallest and fastest where both ends ship together | bitcode | `bitcode` |
| One canonical encoding, for hashing or signing | Borsh | `borsh` |
| Cross-language services with an evolving schema | Protocol Buffers | `prost` |
| Cross-language, read in place | FlatBuffers or Cap'n Proto | `flatbuffers`, `capnp` |
| Large Rust-only data read in place, such as caches | rkyv | `rkyv` |
| Fixed-layout headers, device or file structures | Raw bytes | `zerocopy`, `bytemuck` |

When unsure, use JSON or TOML and change after measuring.

## Maintenance status

Checked November 2026; verify with `cargo deny check advisories`.

| Do not add | Reason | Instead |
|---|---|---|
| `bincode` | Unmaintained (RUSTSEC-2025-0141) | postcard, bitcode, `wincode`, rkyv |
| `serde_yaml` | Deprecated by its author | see [text formats](references/text-formats.md) |
| `serde_yml` | Unsound and unmaintained (RUSTSEC) | see [text formats](references/text-formats.md) |
| `serde_cbor` | Unmaintained | `ciborium` |
| `rkyv` below 0.8.17 | Security advisories in 2026 | current release |

Adding any crate needs approval first.

## Rules

- A persisted or networked format is a compatibility contract. Version it and test old fixtures.
- Non-self-describing formats (postcard, bitcode, borsh) break when fields are added, removed or
  reordered.
- Limit input size and nesting before decoding untrusted data.
- Keep wire types separate from domain types when they evolve differently.
- Watch Cargo feature unification: another crate can change how your types serialize.
- Test decoding in the crate that builds the binary, with the binary's features.

## References

| Task | File |
|---|---|
| serde attributes, custom impls, enum representations | [references/serde.md](references/serde.md) |
| JSON, TOML, YAML, CSV | [references/text-formats.md](references/text-formats.md) |
| Binary and zero-copy formats | [references/binary-formats.md](references/binary-formats.md) |
| Evolving formats without breaking readers | [references/compatibility.md](references/compatibility.md) |
| Decimals and money | [references/decimals.md](references/decimals.md) |

Borrowing from the input: `rust-core:borrowing`.
