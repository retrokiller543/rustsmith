---
name: forge
description: 'Use when a task reads or writes the repository''s forge: an issue (#123, owner/repo#123, an issue URL), a pull request, CI checks or review comments, or opening, commenting on or updating a pull request. Says how to reach it - GitHub through the gh CLI, Forgejo or Gitea through tea (fj as a fallback) - detecting which one origin is on, then reading issues, pull requests, CI checks and review comments, and the rules for anything that writes. Load before the first forge read or write.'
---

# Forge

## Which forge

Read the host from `git remote get-url origin` (`git@host:owner/repo.git`,
`ssh://git@host[:port]/owner/repo.git` or `https://host/owner/repo.git`), then:

1. `github.com`, or `gh auth status --hostname <host>` succeeds (GitHub Enterprise):
   **GitHub**, through `gh`.
2. A `tea logins list -o json` entry whose `url` host or `ssh_host` is the host:
   **Forgejo/Gitea**, through `tea --login <name>`. One instance can answer on several
   hosts (an SSH host and a web host): match either. `fj -H <host>` covers what `tea`
   lacks (wiki, tags, `fj pr status`).
3. Neither: tell the user which host it is and that no CLI is logged in to it; ask
   before going on. Never fall back to scraping web pages.

Pass the repository explicitly (`--repo owner/repo`, `-r owner/repo`) whenever the
command does not run inside the checkout. Use the CLIs, not an MCP server, unless the
user asks for one.

## Reading

For issues, `issues:issue` (when installed) covers reading and every issue write in more
depth; the table below is the minimum.

| Need | GitHub | Forgejo / Gitea |
|---|---|---|
| Issue with comments | `gh issue view N --comments` | `tea issues N --comments` |
| Issue as JSON | `gh issue view N --json title,body,labels,comments` | `tea api repos/{owner}/{repo}/issues/N` and `…/N/comments` |
| My PR for a branch | `gh pr list --author @me --head <branch> --state all --json number,state,url` | `tea api 'repos/{owner}/{repo}/pulls?state=all&limit=50'`, filter `head.ref` and `user.login` |
| PR detail | `gh pr view N --json title,body,state,headRefName,reviewDecision` | `tea pulls N` or `tea api repos/{owner}/{repo}/pulls/N` |
| CI state of a PR | `gh pr checks N` (`--watch` to wait) | `tea api repos/{owner}/{repo}/commits/<head sha>/status`, or `fj pr status N` |
| CI logs | `gh run view <run> --log-failed` | `fj actions tasks`, then the run's page; logs are not in the API on every version |
| Review threads | `gh api graphql` on `pullRequest.reviewThreads` (resolved state included) | `tea api repos/{owner}/{repo}/pulls/N/reviews`, then `…/reviews/<id>/comments` |
| Plain comments | `gh pr view N --comments` | `tea api repos/{owner}/{repo}/issues/N/comments` |

`tea api` fills `{owner}` and `{repo}` from the current checkout. Forgejo returns
`head.ref` as `refs/pull/N/head` once the source branch is deleted, so match merged pull
requests on the head commit when the branch name fails.

## Writing

Branch names, commit messages, pull request titles and the issue-closing line follow
`forge:git`.

Nothing is written to the forge, and nothing is pushed, without the user approving the
exact text first: a pull request's title and body, a comment, a review reply, a label.

- **Open a pull request:** push the branch, check that none is open for it (table
  above), then `gh pr create --base <base> --title … --body-file …` or
  `tea pulls create --base <base> --head <branch> --title … --description …`. Draft when
  the user says so (`gh pr create --draft`; on Forgejo a `WIP:` title prefix).
- **Reply to and resolve review threads:** GitHub through `gh api graphql`
  (`addPullRequestReviewThreadReply`, `resolveReviewThread`); Forgejo through
  `tea api -X POST …/pulls/N/reviews/<id>/comments` or `fj pr comment`.
- **Never** merge, close, approve or request changes on a pull request unless the user
  asks for exactly that, and never request an automated reviewer the user has not named.
