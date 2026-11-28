# Python with PyO3

Checked with PyO3 0.30.

## Setup

`Cargo.toml`:

```toml
[lib]
name = "wordstats"
crate-type = ["cdylib", "rlib"]

[dependencies]
pyo3 = "0.30"
```

`pyproject.toml`:

```toml
[build-system]
requires = ["maturin>=1.14,<2"]
build-backend = "maturin"

[project]
name = "wordstats"
version = "0.1.0"
```

`maturin develop` installs into the active virtual environment; `maturin build --release` produces
wheels.

## Module

```rust
/// Word statistics, implemented in Rust.
#[pyo3::pymodule]
mod wordstats {
    use pyo3::exceptions::PyValueError;
    use pyo3::prelude::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// Returns the longest word in `text`.
    #[pyfunction]
    fn longest_word(py: Python<'_>, text: &str) -> PyResult<String> {
        py.detach(|| {
            text.split_whitespace()
                .max_by_key(|word| word.chars().count())
        })
        .map(str::to_owned)
        .ok_or_else(|| PyValueError::new_err("text has no words"))
    }

    /// Counts words across calls.
    #[pyclass(frozen)]
    #[derive(Default)]
    pub struct Tally {
        words: AtomicUsize,
    }

    #[pymethods]
    impl Tally {
        #[new]
        fn new() -> Self {
            Self::default()
        }

        fn add(&self, text: &str) -> usize {
            let count = text.split_whitespace().count();

            self.words.fetch_add(count, Ordering::Relaxed) + count
        }
    }
}
```

## Interpreter and threads

- Wrap long Rust work in `py.detach` so other Python threads run. Use `Python::attach` from Rust
  threads that need Python.
- These replace `allow_threads` and `with_gil`, which older examples use.
- Never wait for a Rust lock or thread while attached if its owner needs to attach: it deadlocks.
- Free-threaded Python runs methods in parallel. PyO3 assumes a module is thread-safe unless declared
  `#[pymodule(gil_used = true)]`.
- Prefer `frozen` classes with interior synchronization. `&mut self` methods raise at runtime when
  borrowed concurrently.

## Types and errors

- Return `PyResult`. Implement `From<MyError> for PyErr`, and define exception types with
  `create_exception!` when callers should catch them separately.
- A panic arrives as `pyo3_runtime.PanicException`, which derives from `BaseException`, so
  `except Exception` does not catch it. It is a bug report, not an error API.
- Conversions to `String` and `Vec` copy. Borrow `&str` and `&[u8]`, and pass large data in one call.
- A `#[pyclass]` is not extractable by value unless declared `#[pyclass(from_py_object)]`.

## Shipping

- The `abi3-py3XY` features give one wheel for that version and later. Free-threaded builds cannot
  load `abi3`; `abi3t` covers them from Python 3.15.
- Add `.pyi` stubs and `py.typed` for type checkers.
- Test the built module from Python, on each supported version.
- For `asyncio`, evaluate `pyo3-async-runtimes`.
