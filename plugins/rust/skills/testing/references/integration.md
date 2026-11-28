# Integration tests

## Nextest configuration

`.config/nextest.toml`:

```toml
[profile.default]
retries = 0
slow-timeout = { period = "60s", terminate-after = 2 }
leak-timeout = { period = "500ms", result = "fail" }

[test-groups]
containers = { max-threads = 4 }

[[profile.default.overrides]]
filter = "binary(~postgres)"
test-group = "containers"
```

A `binary()` filter that matches no test binary is a configuration error (seen with nextest 0.9.152),
so add an override only once the binary exists.

Split slow and fast cohorts into separate recipes or profiles when the suite grows, and publish
visible test counts and failures from CI.

## Real services

- Use testcontainers for real databases, and limit concurrency with a nextest test group.
- Test against the real engine where behaviour depends on it; an in-memory fake often lacks
  constraints, isolation and locking.
- Capture real external formats (for example, records written by the actual tool) as decode
  fixtures.
- Use throwaway namespaces and delete them.

## Conformance suites

When several backends share a contract, write the cases once. Each backend supplies a harness that
provides a fresh, empty instance, and runs the same cases and the same migrations.

## Temporary fixtures

- Create them under the target directory, with the nested build output inside the fixture so cleanup
  removes it.
- Guard cleanup: delete only directories carrying your marker and exact prefix, and reject path
  escapes.

## Link-time registration

Tests relying on cross-crate registries need the registering crate linked into the test binary:
`extern crate my_lib;`. Types defined in the test file itself need no anchor. See `rust:proc-macros`.
