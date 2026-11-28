# Compatibility

Decide which directions must work: new code reading old data, old code reading new data, or both.

## Changes by format

| Change | JSON, CBOR, named MessagePack | Protocol Buffers | postcard, bitcode, Borsh |
|---|---|---|---|
| Add a field | Safe with `default`, unless readers deny unknown fields | Safe with a new number | Breaking |
| Remove a field | Safe only if readers have a default | Reserve the number | Breaking |
| Rename | Breaking without `alias` | Safe | Safe (names are not encoded) |
| Reorder fields | Safe | Safe | Breaking |
| Add an enum variant | Breaks old readers | Handle unknown values | Append only; breaks old readers |

## Practice

- Put a version or protocol number in front of non-self-describing data, and keep a decoder for each
  version still supported.
- Keep wire types in their own module or crate.
- Commit fixtures produced by released versions and decode them in tests.
- When a persisted record gains a field, define the meaning for records written before it.
- Do not drop or retype a field while any writer or migration still produces it.
- For checksums, signatures and cache keys, assert literal encoded bytes or digests. A failing
  assertion means compatibility broke; do not just update the expected value.
- Never hash an encoding that is not canonical, such as JSON with unspecified key order.
