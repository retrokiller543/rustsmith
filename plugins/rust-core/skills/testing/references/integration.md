# Integration tests

## Test data and services

Test against mocked data or against real services. Never depend on a shared or production
environment.

| Approach | Use for |
|---|---|
| Mocked data | Parsing, mapping, business logic and error handling |
| Real services via testcontainers | Behaviour the service decides: queries, constraints, transactions, locking, protocols |

### Mocked data

- Use exactly the real format. Start from a captured sample, not from a shape written from memory.
- Strip personal data and secrets before committing it. Replace values with fake ones of the same
  type and form.
- Keep structure, field order where it matters, escaping, nulls, optional fields and edge values.
- Commit samples as fixtures, and refresh them when the real format changes.

### Containers

- Pin image tags to the versions you deploy.
- Wait until the service is ready, not only until the container starts.
- Give each test its own data so tests can run in any order and in parallel.
- Limit how many containers run at once with a nextest test group.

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

Split slow and fast tests into separate recipes or profiles when the suite grows, and publish
visible test counts and failures from CI.

## Shared contract tests

When several implementations share a trait or contract, write the cases once. Each implementation
supplies a harness that provides a fresh, empty instance, and runs the same cases.

## Temporary files

- Give each test its own temporary directory, removed by a guard that runs even when the test fails.
- Code that deletes directories must refuse paths it did not create, including through `..` or
  symlinks.

## Link-time registration

Tests relying on cross-crate registries need the registering crate linked into the test binary:
`extern crate my_lib;`. Types defined in the test file itself need no anchor. See `rust-macros:proc-macros`, if installed.
