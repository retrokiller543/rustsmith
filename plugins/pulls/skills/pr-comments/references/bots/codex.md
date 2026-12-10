# Codex

## Recognise

Author `chatgpt-codex-connector[bot]` on GitHub. A review posted by hand from a local
`codex review` or `codex exec` run shows up under the user's own account. Recognise it by
its form (a findings list with priorities and file references), and treat it as the
user's comment, not a bot's.

## Severity

Findings carry a priority badge such as `P1` or `P2`, P1 being the most serious. Show it
as the severity.

## Summary comment

The review body summarises the run and is not a thread. Its inline comments are the items
to answer.

## Never

- Ask it to implement a fix on the pull request; it pushes outside the approval flow.

## Replies

It does not learn from replies. Answer for the human reader: say what changed, or why
the code is right, with evidence.
