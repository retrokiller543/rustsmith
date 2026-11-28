# Text formats

## JSON (`serde_json`)

- Non-finite floats (`NaN`, infinity) serialize as `null`. Reject them earlier if that matters.
- JavaScript loses precision above 2^53. Send large identifiers as strings.
- Numbers pass through `f64` for fractions unless `arbitrary_precision` is enabled; see
  [decimals.md](decimals.md).
- `from_slice` and `from_str` can borrow from the input; `from_reader` cannot, and is slow on an
  unbuffered reader. Reading the whole input first is often faster.
- Stream large arrays of values as newline-delimited records.
- Consider `simd-json` only after profiling shows parsing is the cost.

## TOML (`toml`)

- Good for human configuration. It has no `null`: leave optional fields out.
- Use `deny_unknown_fields` so typos fail loudly.
- To edit a user's file and keep comments, use `toml_edit`.

## YAML

Use it only when something requires it. `serde_yaml` is deprecated and `serde_yml` is unsound.
Options seen in November 2026; confirm status before choosing:

| Crate | Fits |
|---|---|
| `yaml_serde` | Closest replacement: the YAML organization's maintained fork of `serde_yaml` |
| `serde-saphyr` | New typed configuration code |

Quote strings that could read as another type, and limit input from untrusted sources.

## CSV (`csv`)

- Derive serde on a row type and let the header map columns.
- Decide how empty fields, extra columns and encodings behave, and test them.
- Flush the writer and check the error; buffered data can otherwise be lost silently.
- Spreadsheet applications may execute cells starting with `=`, `+`, `-` or `@`. Escape untrusted
  cells in exports meant for them.
