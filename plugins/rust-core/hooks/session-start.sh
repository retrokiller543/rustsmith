#!/usr/bin/env bash
# Prints a reminder to load the core Rust skill, only inside Rust projects.

set -u

is_rust_project() {
    local dir=$1

    while [[ -n $dir && $dir != / ]]; do
        [[ -f $dir/Cargo.toml ]] && return 0
        [[ $dir == "${HOME:-}" ]] && break
        dir=$(dirname -- "$dir")
    done

    [[ $1 == "${HOME:-}" || $1 == / ]] && return 1

    compgen -G "$1/*/Cargo.toml" >/dev/null
}

if is_rust_project "${CLAUDE_PROJECT_DIR:-$PWD}"; then
    cat <<'MESSAGE'
This is a Rust project. Before reading, writing or reviewing Rust code or Cargo manifests, load the `rust-core:rust` and `rust-core:constitution` skills with the Skill tool.
Load these only when the task covers them: `rust-core:async`, `rust-core:sync-concurrency`, `rust-core:borrowing`, `rust-core:testing`.
Other installed `rust-*` plugins add more skills; load those whose description matches the task.
MESSAGE
fi

exit 0
