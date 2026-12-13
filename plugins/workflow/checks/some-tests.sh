#!/usr/bin/env bash
# Runs the workflow tests whose file names hold one of the given words, in a temporary copy of the
# plugin, since `claude plugin test` runs every test file of a folder and takes no filter.
set -euo pipefail

if [ "$#" -eq 0 ]; then
  echo "usage: $0 <word in a test file's name>..." >&2
  exit 2
fi

plugin="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tests=(-type f -name '*.test.ts*')
unwanted=()
unknown=()

for word in "$@"; do
  unwanted+=(! -name "*$word*")

  if [ -z "$(find "$plugin" "${tests[@]}" -name "*$word*")" ]; then
    unknown+=("'$word'")
  fi
done

if [ "${#unknown[@]}" -gt 0 ]; then
  echo "no test file name holds: ${unknown[*]}" >&2
  exit 1
fi

copy="$(mktemp -d)"
trap 'rm -rf "$copy"' EXIT

cp -R "$plugin" "$copy/workflow"
find "$copy/workflow" "${tests[@]}" "${unwanted[@]}" -delete

claude plugin test "$copy/workflow"
