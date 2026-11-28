# Go

| Approach | Trade-off |
|---|---|
| cgo over a [C ABI](c-abi.md) | The standard route; needs a C toolchain |
| `purego` loading a shared library | No cgo; signatures are declared by hand and unchecked |
| `uniffi-bindgen-go` | Generated bindings; third party and tied to specific UniFFI versions |
| A separate process | No linking at all; costs serialization |

## cgo

Wrap the C calls in a Go type so the rest of the program never sees them. This uses the library and
header from [c-abi.md](c-abi.md). Copy both next to the Go module, here named `go`:

```bash
cargo build --release
cbindgen --config cbindgen.toml --output go/include/counter.h
mkdir -p go/lib
cp target/release/libcounter.a go/lib/
objcopy --remove-section=.llvmbc --remove-section=.llvmcmd go/lib/libcounter.a
(cd go && go build -a)
```

Recent Go releases (seen with 1.27) reject a static library containing LLVM bitcode sections, which
Rust's standard library carries: `disallowed LTO section ".llvmbc"`. Strip them from the copy as
above, or link the shared library with `-L${SRCDIR}/lib -lcounter`. These steps were checked on
Linux.

```go
package main

/*
#cgo CFLAGS: -I${SRCDIR}/include
#cgo LDFLAGS: ${SRCDIR}/lib/libcounter.a -lm -ldl -lpthread
#include <stdlib.h>
#include "counter.h"
*/
import "C"

import (
	"errors"
	"fmt"
	"log"
	"unsafe"
)

// Counter owns a Rust counter. It is not safe for concurrent use.
type Counter struct {
	handle *C.Counter
}

// NewCounter allocates a counter that must be closed.
func NewCounter() *Counter {
	return &Counter{handle: C.counter_new()}
}

// Close releases the counter.
func (counter *Counter) Close() {
	C.counter_free(counter.handle)
	counter.handle = nil
}

// Add adds the decimal number written in text.
func (counter *Counter) Add(text string) error {
	raw := C.CString(text)
	defer C.free(unsafe.Pointer(raw))

	if C.counter_add(counter.handle, raw) != C.CounterStatus_Ok {
		return errors.New("counter rejected the value")
	}

	return nil
}

// String describes the counter.
func (counter *Counter) String() string {
	text := C.counter_describe(counter.handle)
	defer C.counter_string_free(text)

	return C.GoString(text)
}

func main() {
	counter := NewCounter()
	defer counter.Close()

	if err := counter.Add("42"); err != nil {
		log.Print(err)
		return
	}

	fmt.Println(counter)
}
```

## Rules

- Free `C.CString` with `C.free`, and Rust strings with the library's release function.
- Rust must not keep a pointer to Go memory after the call returns, unless it is pinned with
  `runtime.Pinner`. Memory passed to C must not contain unpinned Go pointers.
- Each cgo call has overhead. Make fewer, larger calls.
- A goroutine can move between OS threads. Do not rely on Rust thread-locals across calls without
  `runtime.LockOSThread`.
- A call into Rust occupies an OS thread until it returns.
- For callbacks, export a Go function with `//export` and pass a `runtime/cgo.Handle` as the context.
- Static linking needs the system libraries listed by
  `cargo rustc --release --crate-type staticlib -- --print native-static-libs`.
- Cross-compiling needs a C cross-compiler for the target, set through `CC`.
- Go's build cache does not notice that the library changed: a plain `go build` can keep the old
  one. Build Rust first, then use `go build -a`.
