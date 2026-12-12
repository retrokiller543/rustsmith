---
name: breakdown-issue
description: 'Use when the person asks to break down or split an issue, or whether it needs sub-issues ("break down #42", "does #57 need sub-issues?"). Decides whether a GitHub or Forgejo issue should be split into sub-issues, and if so drafts them - as many as the work really has, along real seams (parts that land in sequence, independent pieces, separate pull requests) - and creates them only after the user approves the exact drafts, linked to the parent and to each other. Concludes "no breakdown needed" when the issue is one piece of work, and offers a clarifying comment instead when it is too unclear to split. Supports --dry-run.'
argument-hint: "<#N | owner/repo#N | URL> [--dry-run]"
---

# Break down an issue

First the question: does this issue need sub-issues at all? If it does, draft the ones
the work needs, each something one pull request can build and get reviewed on its own.

Load `forge:forge` and `issues:issue` first.

## Rules

- **Allowed writes:** the approved sub-issues and their links (parent, blocked-by, and on
  Forgejo the parent's task list), **or** one comment on the issue. Never both in one run.
  Never change the parent's title, labels or state.
- **No invented requirements.** Every sub-issue traces back to the issue, its comments or
  its parent. Assumptions are told to the user, not written into a sub-issue as fact.
- **No duplicates:** work an existing sub-issue covers is not drafted again.
- **No code changes and no git writes.** Reading the code is expected.

## 1. Read

Read the issue as `issues:issue` describes, with its sub-issues and parent. In the
repository the work lives in, look at the code it touches to see what parts the change
really has. Show at most six lines: reference, state, what is asked, existing sub-issues.

## 2. Does it need a breakdown?

**No breakdown** when the issue is one coherent change one pull request carries. Say so in
a line or two, with the reason, and stop. That is a normal outcome.

**Break it down** when it has parts worth tracking or reviewing separately:

- steps where one must land first (a data model or migration, then the API, then the UI);
- independent pieces (several commands, endpoints, screens);
- parts in different repositories;
- a change too large to review comfortably in one pull request.

Fewer meaningful sub-issues beat many small ones. A sub-issue is not a plan task: tasks
are made later by `workflow:plan-first`, inside one sub-issue.

**Unclear** (the goal is missing, or a wrong split would build the wrong thing) → step 5.

## 3. Draft

**Title:** under ~80 characters, the area and the outcome, in the style of the parent.

**Body:**

```markdown
## Goal
<1–3 sentences: what this part achieves>

## Acceptance criteria
- <observable outcome>

## Depends on
<other sub-issues that must land first, by their number in this draft>

Part of #<parent>
```

Keep the set consistent: what one sub-issue needs from another is an acceptance
criterion of the other, and the order is stated in "Depends on". Kind and labels follow
the parent. Leave them unassigned unless the user says otherwise.

## 4. Approve

```
Parent: #N <title>
Why this split: <one line>
Assumptions: <one per line, or none>

── 1 ──
Title: …
<body>

── 2 · depends on 1 ──
…
```

Ask: `Create sub-issues`, `Issue is unclear — draft a comment instead` (→ step 5),
`Cancel`. Edits (text, merging, splitting or dropping sub-issues) are applied, all drafts
shown again, and asked again. Only `Create sub-issues` on the latest drafts is approval.

## 5. Unclear: suggest a comment

Say in a few lines what blocks the breakdown, then offer one or two comment drafts
(closed questions, only what blocks the split, nothing earlier comments already asked),
`Create sub-issues anyway` if drafts were possible with stated assumptions, or `Cancel`.
Post the approved comment as `issues:issue` describes, and stop.

## 6. Create

With `--dry-run`, print every command and body and stop. Otherwise, in draft order:

1. Create each sub-issue: on GitHub `gh issue create … --parent <N>`; on Forgejo
   `tea issues create …` with `Part of #N` in the body.
2. Replace the draft numbers in "Depends on" with the real ones (edit each body you just
   created), then link them: `gh issue edit <sub> --add-blocked-by <other>`, or the
   Forgejo dependencies call in `issues:issue`.
3. Forgejo only: append the sub-issues to the parent's body as a task list
   (`- [ ] #12`), the one parent edit this skill makes, approved with the drafts.

Any failure: stop, re-read the parent's sub-issues to see what exists, and ask before
going on.

## 7. Done

One line per sub-issue, `Created #M: <title>` with its link and what it depends on. Offer to
start on the first one that has no open dependency. On a yes, load `workflow:plan-first` for it
yourself; the user never has to run it.
