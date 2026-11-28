# Borrowing within structures

## Split the borrow

A method taking `&mut self` borrows everything. Borrow the fields you need instead.

```rust
/// Pending jobs and a record of what ran.
#[derive(Default)]
pub struct Queue {
    pending: Vec<String>,
    log: Vec<String>,
}

impl Queue {
    pub fn run_all(&mut self) {
        let Self { pending, log } = self;

        for job in pending.drain(..) {
            log.push(job);
        }
    }
}
```

For two elements of one slice, use `split_at_mut` or `get_disjoint_mut`.

```rust
pub fn move_amount(balances: &mut [u64], from: usize, to: usize, amount: u64) -> bool {
    let Ok([source, target]) = balances.get_disjoint_mut([from, to]) else {
        return false;
    };

    let (Some(remaining), Some(total)) = (source.checked_sub(amount), target.checked_add(amount))
    else {
        return false;
    };

    *source = remaining;
    *target = total;

    true
}
```

## Take it out, put it back

```rust
use std::mem;

/// Collects lines and hands them over in batches.
#[derive(Default)]
pub struct Batcher {
    current: Vec<String>,
    batches: Vec<Vec<String>>,
}

impl Batcher {
    pub fn seal(&mut self) {
        self.batches.push(mem::take(&mut self.current));
    }
}
```

## Self-referential data

A struct cannot safely hold a buffer and references into it. In order of preference:

1. Let the caller own the buffer and make the view `View<'a>`.
2. Store ranges or indices and slice on demand.
3. Use cheaply cloned shared slices (`bytes::Bytes`, `Arc<str>` with ranges).
4. Use `self_cell` or `yoke` when a borrowed form must travel with its owner. Ask before adding it.

Never hand-roll it with raw pointers or lifetime transmutes.

```rust
use std::ops::Range;

/// A document that remembers where its words are.
pub struct Document {
    text: String,
    words: Vec<Range<usize>>,
}

impl Document {
    pub fn new(text: String) -> Self {
        let words = text
            .split_whitespace()
            .map(|word| {
                let start = word.as_ptr() as usize - text.as_ptr() as usize;

                start..start + word.len()
            })
            .collect();

        Self { text, words }
    }

    pub fn word(&self, index: usize) -> Option<&str> {
        self.words.get(index).map(|range| &self.text[range.clone()])
    }
}
```

Ranges stay valid only while the text is unchanged; keep both private.

## Graphs

Store nodes in a `Vec` or arena and link them by typed index. It avoids `Rc<RefCell<_>>` and the
runtime borrow failures that come with it.
