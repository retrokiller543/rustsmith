---
name: create-issue
description: 'Use when the person asks to file, open, log or report an issue, a bug or a task ("make an issue for this", "log that as a bug", "track this for later"). Files a GitHub or Forgejo issue from a short description and optionally a screenshot or error output: picks the repository and kind (bug, feature, task), drafts an issue someone can pick up without asking anything, checks for duplicates, and creates it only after the user approves the exact draft. Optionally assigns it to the user and starts the branch when they are working on it now. Supports --dry-run.'
argument-hint: "<short description> [screenshot path] [--dry-run]"
---

# Create an issue

An issue that someone, often a future you or an implementer agent, can pick up without
asking the reporter anything. Created only once the user has seen and approved it.

Load `forge:forge` and `issues:issue` first.

## Rules

- **One write:** a single issue create; then, only if the user is working on it now,
  assigning it to them and labelling it as `issues:issue` (Status flows) describes.
- **No invented facts.** Steps, versions, error text and paths come from the user, the
  screenshot or output they gave, or code you actually read. Unknowns become open
  questions in the draft, or are left out.
- **Never create a second issue to fix the first.** Unsure whether a create went
  through: search for its title before trying again.

## 1. Gather

- **Description:** from the arguments or the message. Nothing describing a problem or a
  piece of work: ask for one sentence and stop.
- **Evidence** (optional): a screenshot path (read it), pasted output, or a failing
  command. A screenshot only pasted into the chat cannot be uploaded; describe what it
  shows instead.
- **Repository:** the one the user names; else the current checkout's `origin`; else ask.
  Never guess between several checkouts.
- **Working on it now?** Ask if the user did not say. No answer means no.
- **Parent** (optional): an issue it is part of.

## 2. Duplicates

Search open and recently closed issues with 2–3 distinctive terms:

- GitHub: `gh issue list --state all --search "<terms>" --limit 10 --json number,title,state`
- Forgejo: `tea issues ls --state all --keyword "<terms>" --limit 10`

Keep up to three plausible matches for the draft. The user decides; do not stop because
of them.

## 3. Draft

**Kind.** `bug` (something behaves wrongly), `feature` (new or changed behaviour) or `task`
(maintenance, refactoring, chores). Express it the way the repository does: a GitHub issue
type if the repository has types (`gh issue create --type`), else a label it already has
(`gh label list`, `tea labels ls`). Never create a label or type.

**Title.** A bug names the symptom and where (`sync: uploads retry forever after a 413`),
not the fix; anything else is the outcome in one line. Under ~80 characters, matching the
style of recent issues.

**Body.** Markdown, short, every sentence adding something. Drop empty sections.

For a bug:

```markdown
## What happens
<1–3 sentences: behaviour, where, how often>

## Steps to reproduce
1. …

## Expected
## Actual
<exact error text or output, in a code block>

## Environment
<version or commit, OS, config that matters>

## Notes
<open questions; "possibly in `src/…`" when a quick code search points somewhere, marked as a guess>
```

For a feature or task:

```markdown
## Goal
<what changes and why>

## Acceptance criteria
- <observable outcome>

## Notes
<constraints, links, open questions>
```

Acceptance criteria are what `workflow:plan-first` builds against, so make each one
observable. Add `Part of #P` as the last line when there is a parent.

## 4. Approve

```
Repository: owner/repo · Kind: bug (type Bug | label bug) · Parent: #P or none
Assign to you and start: yes | no
Possible duplicates: #12 <title> (open) | none found

Title: …
<body>
```

Ask: `Create`, `Change kind`, `Cancel`. Changes the user asks for: apply them, show the
whole draft again, ask again. Only `Create` on the latest draft is approval.

## 5. Create

With `--dry-run`, print the exact command and body and stop.

- GitHub: `gh issue create --title "<title>" --body-file - [--type <type> | --label <label>] [--parent P] [--assignee @me]`
- Forgejo: `tea issues create --title "<title>" --description "<body>" [--labels <label>] [--assignees <login>]`;
  with a parent, add `- [ ] #N` to the parent's task list as `issues:issue` describes,
  after approving that edit too.

A failure caused by the type, label or assignee: report it and ask before retrying
without that field.

## 6. Done

`Created #N: <title>` with the link, kind and assignee. If the user is working on it now,
offer to start on it, with the branch name from `forge:git`. On a yes, load
`workflow:plan-first` for #N yourself; the user never has to run it.
