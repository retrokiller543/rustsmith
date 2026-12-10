---
name: review-pr
description: Help the user review someone else's pull request on GitHub or Forgejo - read its issue and existing comments, check it out in a throwaway worktree, summarise the change, rate its risk, point out the parts a person should read by hand (breaking changes, authorization, migrations, data deletion, concurrency), run the numbered rules on it through workflow:review when installed, and add an agent review limited to medium and high findings. Read-only; nothing is posted unless the user asks. Use when asked to help review a pull request ("help me review #134", "look at owner/repo#12").
argument-hint: "<#N | owner/repo#N | URL>"
---

# Help review a pull request

The user is the reviewer; this gives them a head start. Read-only: post nothing on the
pull request unless the user asks, and then as `pulls:pr-comments` describes.

## 1. Read

- The pull request (`forge:forge`), its diff against its base, and its conversation
  (`pulls:pr-comments`).
- The issue it closes or references, with its acceptance criteria (`issues:issue`, or
  `forge:forge`).
- Code beyond the diff where needed. Check the pull request out in a separate worktree
  beside the project, never by switching the user's checkout and never inside the project
  (editors index such a checkout as part of it). GitHub and Forgejo both publish
  `refs/pull/N/head`:

  ```bash
  git fetch origin pull/<N>/head:review/pr-<N>
  git worktree add ../<project>-worktrees/review+pr-<N> review/pr-<N>
  ```

  Remove both when done: `git worktree remove …` and `git branch -D review/pr-<N>`.

## 2. Assess

- **Summary:** what the change does, briefly; a small diagram when a flow is easier to see
  than read.
- **Risk:** Low, Medium or High, with a one-line reason.
- **Read by hand:** breaking changes (public API, configuration, wire or storage formats),
  authorization and access checks, migrations, data deletion, concurrency, and anything
  the acceptance criteria hinge on, each with `file:start-end`.
- **Rules:** when `workflow:review` is installed, run it in the review worktree with the
  scope `commits <base>..<head>`, and report its FAIL, MANUAL and NOT CHECKED lines. Its
  record stays in the review worktree, which is removed afterwards, so it never mixes
  with the user's own reviews.
- **Agent review:** only medium and high findings: bugs, missed acceptance criteria,
  security, data loss, broken compatibility. No style points (the rules cover those).
  Each with `file:line` and why it matters. Do not repeat what existing comments already
  raise.

## 3. Report

```
Pull request: #N <title> (<author>, base ← head)
Issue: #M <title> | none

Risk: <Low|Medium|High> — <reason>

Summary: <a few lines, optionally a diagram>

Read by hand:
- <part> — <file:start-end>

Rules: <all clear | the FAIL / MANUAL / NOT CHECKED lines>

Agent review:
- <High|Medium> <file:line> — <finding and why it matters>
  (or "nothing medium or high")
```

Then offer to draft review comments for chosen findings; post them only after the user
approves each text.
