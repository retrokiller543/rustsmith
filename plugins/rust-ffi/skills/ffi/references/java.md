# Java and Kotlin

| Situation | Use |
|---|---|
| Java 22 or newer, calling plain functions | The Foreign Function and Memory (FFM) API over a [C ABI](c-abi.md) |
| Older Java, Android, or Rust working with Java objects | JNI through the `jni` crate |
| Idiomatic Kotlin, or Kotlin plus other languages | [UniFFI](uniffi.md) |

## FFM

No Java-specific Rust code. Declare each function's layout by hand, or generate the declarations
from the header with `jextract`. This calls the library from [c-abi.md](c-abi.md):

```java
import java.lang.foreign.Arena;
import java.lang.foreign.FunctionDescriptor;
import java.lang.foreign.Linker;
import java.lang.foreign.MemorySegment;
import java.lang.foreign.SymbolLookup;
import java.lang.foreign.ValueLayout;
import java.lang.invoke.MethodHandle;
import java.nio.file.Path;

public final class Main {
    private static final Linker LINKER = Linker.nativeLinker();

    public static void main(String[] args) throws Throwable {
        try (Arena arena = Arena.ofConfined()) {
            SymbolLookup library = SymbolLookup.libraryLookup(Path.of(args[0]), arena);
            MethodHandle create = handle(library, "counter_new",
                    FunctionDescriptor.of(ValueLayout.ADDRESS));
            MethodHandle add = handle(library, "counter_add", FunctionDescriptor.of(
                    ValueLayout.JAVA_INT, ValueLayout.ADDRESS, ValueLayout.ADDRESS));
            MethodHandle describe = handle(library, "counter_describe",
                    FunctionDescriptor.of(ValueLayout.ADDRESS, ValueLayout.ADDRESS));
            MethodHandle freeText = handle(library, "counter_string_free",
                    FunctionDescriptor.ofVoid(ValueLayout.ADDRESS));
            MethodHandle free = handle(library, "counter_free",
                    FunctionDescriptor.ofVoid(ValueLayout.ADDRESS));
            MemorySegment counter = (MemorySegment) create.invokeExact();

            try {
                int status = (int) add.invokeExact(counter, arena.allocateFrom("42"));

                if (status != 0) {
                    throw new IllegalStateException("counter_add failed: " + status);
                }

                MemorySegment text = (MemorySegment) describe.invokeExact(counter);

                try {
                    System.out.println(text.reinterpret(Long.MAX_VALUE).getString(0));
                } finally {
                    freeText.invokeExact(text);
                }
            } finally {
                free.invokeExact(counter);
            }
        }
    }

    private static MethodHandle handle(SymbolLookup library, String name, FunctionDescriptor type) {
        return LINKER.downcallHandle(library.findOrThrow(name), type);
    }
}
```

- Run with `--enable-native-access=ALL-UNNAMED`, or name the module. Recent Java warns without it,
  for `System.loadLibrary` too, and plans to block the call.
- An `Arena` bounds the memory it allocates; do not let segments escape it.
- Return Rust memory to Rust's release function. An arena does not own it.
- Check for a null segment before reading it.
- Java has no unsigned types: a `u64` arrives as `long`.

## JNI

Checked with `jni` 0.22, whose API differs from the 0.21 examples found widely.

```toml
[lib]
name = "words"
crate-type = ["cdylib"]

[dependencies]
jni = "0.22"
```

```rust
use jni::EnvUnowned;
use jni::errors::{Result, ThrowRuntimeExAndDefault};
use jni::objects::{JClass, JString};
use jni::sys::jint;

#[unsafe(no_mangle)]
pub extern "system" fn Java_Words_count<'local>(
    mut unowned: EnvUnowned<'local>,
    _class: JClass<'local>,
    text: JString<'local>,
) -> jint {
    unowned
        .with_env(|env| -> Result<jint> {
            let text = text.try_to_string(env)?;
            let count = text.split_whitespace().count();

            Ok(jint::try_from(count).unwrap_or(jint::MAX))
        })
        .resolve::<ThrowRuntimeExAndDefault>()
}
```

```java
public final class Words {
    static {
        System.loadLibrary("words");
    }

    static native int count(String text);

    public static void main(String[] args) {
        System.out.println(count("one two three"));
    }
}
```

- Do all work inside `with_env`. Its error policy turns errors and panics into Java exceptions.
- The symbol name encodes package, class and method. Let `jni_mangle` or `native_method!` produce it
  rather than mangling by hand.
- Object references are valid only during the call. Keep one with a global reference.
- Free local references in long loops.
- Native threads must attach to the VM, and may not see application classes through the default
  class loader. Look classes up early.
- Hold a Rust object as a `long` handle, released by an explicit `close()`.
