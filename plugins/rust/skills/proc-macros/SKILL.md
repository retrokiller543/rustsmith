---
name: proc-macros
description: Use when writing, changing, reviewing or debugging Rust macros - derive, attribute or function-like proc macros, syn and quote code, macro_rules, macro diagnostics and spans, generated paths, macro feature flags, or link-time registration with linkme or inventory.
---

# Rust macros

## Do you need one?

Try in order: a function, type or trait; then `macro_rules!`; then a code-generation step; then a
proc macro. A proc macro costs compile time and tooling support.

## Structure

- Keep each `proc-macro = true` crate thin: entry points only, paired with its library crate. Share
  logic between macro crates through a normal `*-macros-core` library, which can be unit-tested.
- Parse, build a typed model, then emit. Macros emit inspectable descriptors and calls into library
  code, not an opaque second runtime.
- Offer a non-macro builder API for what the macro generates.

```rust,proc-macro
use proc_macro::TokenStream;
use proc_macro2::TokenStream as TokenStream2;
use quote::quote;
use syn::{Data, DeriveInput, parse_macro_input};

#[proc_macro_derive(Describe)]
pub fn derive_describe(input: TokenStream) -> TokenStream {
    let input = parse_macro_input!(input as DeriveInput);

    expand(&input)
        .unwrap_or_else(syn::Error::into_compile_error)
        .into()
}

fn expand(input: &DeriveInput) -> syn::Result<TokenStream2> {
    let Data::Struct(_) = &input.data else {
        return Err(syn::Error::new_spanned(
            &input.ident,
            "Describe supports structs only",
        ));
    };

    let ident = &input.ident;
    let (impl_generics, type_generics, where_clause) = input.generics.split_for_impl();
    let describe = cfg!(feature = "describe").then(|| {
        quote! {
            impl #impl_generics #ident #type_generics #where_clause {
                pub const NAME: &'static str = ::core::stringify!(#ident);
            }
        }
    });

    Ok(quote!(#describe))
}
```

## Rules

### Feature flags resolve in the crate that sees them

- Gate optional output inside the macro crate with `cfg!(feature = "x")`: emit tokens when enabled,
  nothing when disabled.
- Never emit `#[cfg(feature = "x")]` or `#[cfg_attr(feature = "x", ..)]` for your feature: it
  resolves against the user's crate.
- Emitted `cfg` is right only for properties of the user's build, such as `target_family = "wasm"`.
- `cfg!` inside a proc macro describes the **host** and the macro crate, not the compilation target.
  Target-dependent choices need an explicit override (a feature, or a build-script-set cfg) to
  survive cross-compiling.

### Keep diagnostics and editor navigation working

- Preserve user token spans: `syn::Error::new_spanned`, `quote_spanned!`, stored key spans.
- Reuse the user's identifiers and paths verbatim, so rust-analyzer hover and go-to-definition work.
- Parse path arguments as `syn::Path` and emit them unchanged; they resolve through the user's
  imports. Add no keyword aliases.
- For arguments that take logic, accept ordinary Rust expressions, not a mini-language. Keep long
  logic in user functions.
- For call-site location, emit spanned `file!()`, `line!()` and `column!()`;
  `Location::caller()` can resolve to the attribute's line.

### Generated paths and names

- Emit absolute paths (`::mycrate::...`) through one configurable root, so facade and direct use both
  work. Allow `#[mycrate(crate = path)]` where renaming is plausible.
- Put support items in `#[doc(hidden)] pub mod __private`. Pin the macro and runtime crates to the
  exact same version (`=x.y.z`), since the macro depends on hidden items.
- Third-party paths emitted bare make that crate a required direct dependency of the user. Re-export
  it through `__private`, or document it.
- Do not emit a fixed module or item name at the call site; a second invocation collides.
- Order trait items in output like handwritten code, and add no `//` comments to generated code.
  Document generated public items directly.

### Inputs from files

A macro that reads a file at compile time may not rebuild when the file changes. Emit
`include_bytes!` of the file, or track it from `build.rs` with `cargo::rerun-if-changed`.

## Testing

Use trybuild for diagnostics and unit tests on the expansion function. Cover facade and direct use,
feature gates and declaration permutations. See `rust:testing`.

## References

Link-time registries (`linkme`, `inventory`) and their linker traps:
[references/link-time-registration.md](references/link-time-registration.md)
