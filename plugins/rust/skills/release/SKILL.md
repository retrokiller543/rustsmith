---
name: release
description: Use when releasing or versioning Rust crates and binaries, configuring release-plz, cargo-semver-checks, crates.io publishing, changelogs, Rust CI pipelines, cross-compilation or packaging.
---

# Releasing Rust

## Flow with release-plz

- Commits and PR titles follow Conventional Commits; they decide versions and changelogs. With
  squash merging, the PR title and body are the commit.
- Never edit `CHANGELOG.md` by hand.
- Pushing to the default branch opens or updates a release PR. Merging it publishes, tags and
  creates the release.
- Keep `semver_check = true` so `cargo-semver-checks` informs the version.
- Crates that must not publish set `publish = false`.
- While pre-1.0, say clearly that a version bump may break APIs.
- Release, publish and merge only when the owner asks.

## Traps

| Symptom | Cause and fix |
|---|---|
| Release PR opens with no CI | PRs made with the default `GITHUB_TOKEN` trigger no workflows; use a separate token |
| Spurious releases repeat | A merge commit after a tag; squash or rebase release PRs and disable merge commits |
| Empty version proposed repeatedly | A stray non-release commit after the last tag |
| Merged release PR is not recognized | The host deleted the head branch; detect release PRs in a way that survives that, such as a label (check the tool's docs) |
| Release PR is green but nothing ran | Check whether CI skips steps on release branches before trusting it |
| Semver check fails to build docs | Give release jobs the same environment variables and system dependencies as the normal build |
| Stable changelog empty after release candidates | The changelog starts at the last published version; fold the `-rc` sections into the stable one |
| Publish fails on a dependency | A git-only dependency; publish it first |

## Pre-releases

Keep the default branch on stable versions. Publish `X.Y.Z-rc.N` from a separate pre-release branch,
and let a CI check reject pre-release versions in PRs to the default branch.

## Publishing credentials

Prefer crates.io Trusted Publishing (`permissions: id-token: write`) over a stored token. The first
publication of each crate is manual, and each crate needs its publisher configured. A token scoped
to old crate names cannot publish renamed ones.

## References

CI gates, images, cross-compiling and packaging: [references/ci.md](references/ci.md)
