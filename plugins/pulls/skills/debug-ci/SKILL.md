---
name: debug-ci
description: 'Use when the person asks why a build, pipeline, check or pull request is red ("why is CI failing?", "the build is broken"), and from workflow:watch-pr on a failed CI event. Finds out why CI is red on GitHub Actions or Forgejo Actions - the latest run for a branch or pull request, whether it ran on the current commit, the failed job and step, the failing tests or the first real error in its log - then reproduces it locally with the same command and says whether the cause is in the branch, flaky, or outside it. Read-only: never reruns or cancels a run unless asked.'
argument-hint: "[#N | branch | run id]"
---

# Debug CI

Load `forge:forge` first. Read-only: never rerun, cancel or re-trigger a run unless the
user asks for that.

## 1. Find the run

| Need | GitHub | Forgejo / Gitea |
|---|---|---|
| Checks of a pull request | `gh pr checks N` | `tea api repos/{owner}/{repo}/commits/<head sha>/status` (each status has a `target_url`) |
| Recent runs of a branch | `gh run list --branch <branch> --limit 5 --json databaseId,headSha,status,conclusion,workflowName` | `fj actions tasks` (newest first), or the statuses above |
| A run's jobs | `gh run view <run> --json jobs` | the run page from `target_url` |
| Failed log | `gh run view <run> --log-failed` | `fj actions` where the version supports logs; else ask the user to paste the failing step from the run page |

Compare the run's head commit with `git rev-parse HEAD`: a failure on an older commit may
already be fixed. Say which commit it ran on.

## 2. Read the failure

- Prefer the narrowest source: the failing test names from a test report or summary
  before the whole log.
- In a log, find the **first** real error and its context (a compile error, the first
  failing test's assertion and backtrace), usually above the final "exit code 1". Quote
  only that part, never the whole log.
- Note the exact command the step ran, from the workflow file
  (`.github/workflows/`, `.forgejo/workflows/`, `.gitea/workflows/`).

## 3. Reproduce

Run the same command locally, in the branch's worktree, with the same flags and features.
Ask before running anything long-lived or anything that needs services the machine does
not have.

## 4. Classify

| Finding | Meaning |
|---|---|
| Fails locally too | the cause is in the branch: name the file and line, and offer a fix (made through `workflow:act-first` on this branch, stopping before the commit) |
| Passes locally, fails in CI | environment: toolchain or tool version, a missing secret or service, platform, caching; name the difference you can see |
| Passed on rerun before, or unrelated to the change | flaky or outside the branch: say so, change nothing |

## 5. Report

Run and job, commit (current or older), the failing tests or the quoted error, the local
reproduction result, the class above, and the likely cause. Offer a fix only for the
first class.
