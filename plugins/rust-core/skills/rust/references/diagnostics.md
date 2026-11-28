# Errors shown to end users

A user needs to know what failed, where, and what to do next. Type names and debug output tell them
none of that.

## Choosing

| Need | Use |
|---|---|
| A command line tool printing a cause chain | `anyhow`, printed with `{:#}` or `{:?}` |
| Reports with help text, error codes and highlighted input | `miette` |
| A compiler or language tool laying out its own multi-label reports | `annotate-snippets`, `codespan-reporting` or `ariadne` |

`miette` is the usual choice for application diagnostics with a derive. Adding any of these needs
approval first.

## miette

Libraries derive `thiserror::Error` and `miette::Diagnostic` on typed errors. Only the binary enables
the `fancy` feature, which brings the graphical renderer.

```rust
use miette::{Diagnostic, NamedSource, SourceSpan};

/// A configuration line that is not `key=value`.
#[derive(Debug, thiserror::Error, Diagnostic)]
#[error("line is missing `=`")]
#[diagnostic(code(config::syntax), help("write each setting as `key=value`"))]
pub struct SyntaxError {
    #[source_code]
    input: NamedSource<String>,
    #[label("expected `key=value`")]
    span: SourceSpan,
}

pub fn check(name: &str, text: &str) -> Result<(), SyntaxError> {
    let mut offset = 0;

    for line in text.split_inclusive('\n') {
        let setting = line.trim_end();

        if !setting.is_empty() && !setting.contains('=') {
            return Err(SyntaxError {
                input: NamedSource::new(name, text.to_owned()),
                span: (offset, setting.len()).into(),
            });
        }

        offset += line.len();
    }

    Ok(())
}
```

In the binary, return `miette::Result<()>` from `main`:

- `into_diagnostic()` converts other errors; `wrap_err` adds what was being attempted.
- `#[related]` reports several problems at once instead of one per run.
- `#[diagnostic_source]` keeps the labels and help of a wrapped diagnostic.
- Spans are byte offsets into the attached source.
- Do not mix miette and anyhow as the top-level report type.

## Writing the message

- One sentence for the problem, naming the file, key or value. Put the remedy in `help`.
- Say what to do, not which internal check failed.
- Keep stable error codes if users search for or script against them.
- Never put secrets in a message or a source snippet. Redact before attaching input.
- Print to standard error and exit non-zero.
- Check the output without a terminal and with colour disabled.
- Test the facts (variant, code, span), not the rendered layout.
