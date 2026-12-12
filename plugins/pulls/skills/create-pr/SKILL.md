---
name: create-pr
description: 'Use when the person asks to open, create or raise a pull request, and at the end of a workflow that ends in one. Opens a pull request on GitHub or Forgejo for the current branch: safety checks (pushed, not a protected branch, no open duplicate), the base it was cut from, a Conventional Commits title, and a short body built only from the issue, the actual diff, the last review and the gate''s deferred findings, ending in the issue-closing lines. Created after the user approves the exact title and body.'
argument-hint: "[base branch] [--draft]"
---

# Create a pull request

Load `forge:forge` and `forge:git` first: the forge's commands, the title format and the
closing lines are there.

## Checks

If any fails, stop and report it.

1. **Not protected:** the branch is not protected or an integration branch (`forge:git`).
2. **Clean:** `git status --porcelain` is empty, or the user said what to do with the
   rest. Never commit on the way to a pull request without being asked.
3. **Pushed:** `git ls-remote --heads origin <branch>` returns the local head. If not,
   push (`git push -u origin <branch>`) only when the user or a `forge:grant` grant
   allows it; otherwise ask.
4. **Base:** the branch it was cut from (`forge:git`, Base branch). Source differs from
   base, and the branch has commits the base does not.
5. **No duplicate:** an open pull request from this branch (`forge:forge`, "My PR for a
   branch"). One exists: give its link and change nothing.

## Gather

- **Issue:** from the branch name (`forge:git`), the plan's `**Issue:**` line, or the
  user. Read it as `issues:issue` (or `forge:forge`) describes.
- **Diff:** `git diff <base>...HEAD --stat` and the diff itself; `git log <base>..HEAD`.
- **Review:** `.tasks/<branch, / replaced by +>/review.json` and `gate.json`, when they
  exist and their `head` equals the pushed head (see `workflow:review`). A stale one is
  mentioned as stale, not quoted as current.

## Title and body

Title as `forge:git` describes. The body is short, built only from what you gathered;
never claim what you did not verify. One or two lines per section; drop empty sections.

```markdown
## What and why
<the problem, and the cause or motivation>

## Changes
- `<file or area>` — <what changed>

## Acceptance criteria
- [x] <criterion> — <how it is met>
- [ ] <criterion> — <what is missing and why>

## Verification
- `<command>` — <result>
- Review: <all clear | N failures, M manual decisions> (rules reviewed: GENERAL, RUST, P)

## Notes
<deferred review findings with their reason, follow-ups, out of scope>

Closes #42
```

Acceptance criteria come from the issue or the plan; without either, drop the section.
Deferred gate findings always go in Notes.

## Approve and create

Show title, base ← head, draft or not, and the full body. Create only after the user
approves that exact text (or a grant covers opening pull requests on this branch):

- GitHub: `gh pr create --base <base> --head <branch> --title "<title>" --body-file - [--draft]`
- Forgejo: `tea pulls create --base <base> --head <branch> --title "<title>" --description "<body>"`;
  a draft is a `WIP: ` title prefix.

Reviewers: only the ones the user names. Never request an automated reviewer the user has
not named.

## Done

Return the link, title, base ← head, and draft state. When `workflow:plan-first` or
`workflow:act-first` called this skill, go back to that flow, which starts
`workflow:watch-pr`; otherwise offer it, to follow the pull request until it merges.
