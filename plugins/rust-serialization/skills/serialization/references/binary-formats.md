# Binary formats

## Comparison

| Format | Self-describing | Cross-language | Read in place | Evolution |
|---|---|---|---|---|
| MessagePack | Yes | Yes | No | By field name, if encoded as maps |
| CBOR (IETF standard) | Yes | Yes | No | By field name |
| postcard | No | Limited | Borrowed strings and bytes | None built in |
| bitcode | No | No | No | None; format may change between major versions |
| Borsh | No | Yes | No | None built in; one canonical encoding |
| Protocol Buffers | No | Yes | No | By field number |
| FlatBuffers, Cap'n Proto | No | Yes | Yes | Schema rules |
| rkyv | No | No | Yes | None built in |

## MessagePack

`rmp_serde::to_vec` writes structs as arrays, so field order is the contract. Use `to_vec_named` to
write field names.

## postcard

Compact, `no_std` friendly and stable across the 1.x wire format. Use the stable release, not a
release candidate.

```rust
use serde::{Deserialize, Serialize};

/// A sensor reading; field order is part of the wire format.
#[derive(Debug, PartialEq, Serialize, Deserialize)]
pub struct Reading<'a> {
    pub id: u32,
    pub label: &'a str,
}

pub fn encode(reading: &Reading<'_>) -> postcard::Result<Vec<u8>> {
    postcard::to_allocvec(reading)
}

pub fn decode(bytes: &[u8]) -> postcard::Result<Reading<'_>> {
    postcard::from_bytes(bytes)
}
```

Enable the `use-std` or `alloc` feature for `to_allocvec`. `skip_serializing_if` corrupts the
layout: the reader still expects the field.

## Protocol Buffers

- `prost` generates code from `.proto` files in `build.rs`, which needs `protoc` or a Rust parser
  such as `protox`.
- Field numbers are the contract. Never reuse one; mark removed ones `reserved`.
- Unknown fields are dropped, so decoding and re-encoding in an intermediary loses newer data.

## rkyv

Archives Rust values so they can be read without deserializing. `access` validates the bytes first.

```rust
use rkyv::rancor::Error;
use rkyv::util::AlignedVec;
use rkyv::{Archive, Deserialize, Serialize};

/// A cached index entry.
#[derive(Archive, Serialize, Deserialize)]
pub struct Entry {
    pub name: String,
    pub hits: u64,
}

pub fn encode(entry: &Entry) -> Result<AlignedVec, Error> {
    rkyv::to_bytes::<Error>(entry)
}

pub fn hits(bytes: &[u8]) -> Result<u64, Error> {
    let entry = rkyv::access::<ArchivedEntry, Error>(bytes)?;

    Ok(entry.hits.to_native())
}
```

- The bytes must be suitably aligned. Data read from a file or socket may need copying into an
  `AlignedVec`, or the `unaligned` feature.
- Endianness, alignment and pointer-width features change the layout. Writer and reader must match.
- Do not use `access_unchecked` on data you did not produce and protect. Keep rkyv updated: validation
  bugs are security bugs.

## Fixed layouts (`zerocopy`)

For headers whose layout is defined byte by byte. Use explicit endianness types.

```rust
use zerocopy::byteorder::big_endian::{U16, U32};
use zerocopy::{FromBytes, Immutable, KnownLayout, Unaligned};

/// A packet header exactly as it appears on the wire.
#[derive(FromBytes, KnownLayout, Immutable, Unaligned)]
#[repr(C)]
pub struct Header {
    pub version: U16,
    pub length: U32,
}

pub fn split(bytes: &[u8]) -> Option<(&Header, &[u8])> {
    Header::ref_from_prefix(bytes).ok()
}
```

`bytemuck` is the lighter choice for casting slices of plain numeric types.
