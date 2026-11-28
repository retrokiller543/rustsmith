# Modules, naming and public API

## Modules

- Name files and leaf modules after their primary item.
- Implementation code lives in leaf modules. `mod.rs`, or `foo.rs` with a `foo/` directory, holds
  only declarations, re-exports and a little glue.
- Prefer directory modules. The one accepted mix of `foo.rs` and a `foo/` directory is
  `foo.rs` plus `foo/tests.rs`.
- Root modules re-export the public API from private leaf modules.
- Put a substantial feature-gated concern in its own module and gate the `mod` item, instead of
  scattering `cfg` attributes through a shared file.

## Imports

- Glob imports only for `use super::*` in tests, `use Enum::*` in enum-focused code, and
  `pub use sub::*` in non-leaf modules. No preludes.
- Import a trait inside the function that uses it unless the whole file uses its methods.
- Call free functions through their module (`mem::take`, `fs::read`). Import types and use them
  unqualified, qualifying only ambiguous names such as `io::Error`.

## Function signatures

- Libraries return iterators and accept `impl IntoIterator` when they only iterate. Applications may
  take slices and return `Vec<T>` when simpler.
- Return an owned collection when the function builds one anyway, callers will index it or need to
  own it, or it already exists.
- Use `impl Into<T>` parameters only for library call-site ergonomics, not in application code.
- Replace a `bool` parameter with an enum when the call site would be unclear.

## Traits and types

- Define a trait only for generic code, `impl`/`dyn` use, or extension. Otherwise use inherent
  methods. Extension traits end in `Ext`.
- Order trait items, in the trait and in every impl: associated types, consts, functions. Required
  items come before defaulted ones.
- Prefer named fields over tuples, except in single-field newtypes and very local code.
- Derive what derive can express. Derive `Copy` for types that will stay `Copy`, `Clone` for most
  types, `Default` where a natural default exists, and `PartialEq`/`PartialOrd` rather than
  `Eq`/`Ord` unless the stronger guarantee is needed.
- Pair an important `From` impl with a `new()` or `from_foo()` constructor.
- Implement the standard trait (`FromStr`, `Display`, `TryFrom`) instead of a look-alike method.
- Libraries add trait impls proactively; applications add them as needed. Make error types `Copy`
  when their fields allow, and derive `Hash` and `Eq` on likely map keys (`Ord` if clearly ordered).
- An all-public options struct implements `Default`.
- The owner of a type should own its extension trait.

## Naming

| Purpose | Name |
|---|---|
| Constructors | `new`, `new_with_foo`, `try_new`, `from_foo` |
| Access | `foo`, `foo_mut`, `take_foo` |
| Mutation | `set_foo`, `replace_foo` (returns the old value) |
| Closure access | `with_foo`, `with_mut_foo` |
| Conversion | `as_`, `to_`, `into_` with the matching `self` form |

- Pair `len` with `is_empty`.
- No abbreviations an outsider would not know, and no dropping letters from words.
- Short generic parameters that hint at their kind, ideally from the main bound; `T` and `U` when
  unconstrained.
- Descriptive lifetime names; single letters only for up to two input-output ties.
- Declare well-known strings and identifiers as constants.

## Public surface

- `#[non_exhaustive]` on public enums and on public-field structs used across team boundaries.
- `#[must_use]` on results that must not be ignored, error types and lazy computations.
- Mark a public function `const` only if it can stay `const`.
- Overload operators only for their mathematical or logical meaning.
- Treat `#[doc(hidden)]` items as private, but do not rename them or change their visibility unless
  asked.
- Integrate through the ecosystem's standard traits and interfaces (`std`, serde, middleware
  traits). Custom conveniences are additions, not replacements.
- Design internals so a known future variant fits. Keep the user-facing surface concrete and defer
  surface for hypothetical needs.
- Keep a direct builder or manual path beside every macro or convention.
- A library does not take over `main`, global state or the choice of runtime.
- An abstraction over several implementations promises only what all of them support. Fail
  unsupported cases at compile time or with a typed error.

## Conversions and domain types

- A conversion belongs to its type: an inherent method or a `From`/`TryFrom` impl, not a stray free
  mapping function. Gate cross-crate conversions behind an optional dependency.
- Prefer one enum per domain scope (`OrderEvent`, `AccountEvent`) over a catch-all enum. Where one
  channel carries several, add a thin wrapper enum with `From` impls.
- Prefer direct operations over indirection layers that only hide details.
- Prefer explicit named constructors that take only meaningful fields over one kitchen-sink
  constructor.
