---
name: watch-pr
description: Keep an eye on the current branch's pull request, or a whole stack of them, on GitHub or Forgejo until each is merged or closed - wake on new review comments and failing CI, prepare fixes and reply drafts for the user to approve, and tidy away the worktree when it lands. Reach for it right after a push that a pull request tracks, or when asked to watch, follow, monitor or babysit a pull request ("watch my PR", "tell me when someone reviews it").
---

# Watch a pull request

The work is split between two parties so that waiting costs nothing:

- **The `/work` mod** checks each open pull request with `gh` or `tea` every 30 seconds, and
  straight after a `git push`. A check is one cheap read of state, head commit, CI and the forge's
  last-change time; comments and reviews are read only when that time moved, or after ten
  minutes. It spends no tokens. When something new turns up, it queues a prompt that wakes this
  session, so news arrives within about a minute.
- **You** do the thinking when woken: read what changed and prepare fixes and replies. They go in
  `pending`, which the `/work` **Needs you** tab shows, and wait there for the user's yes before
  anything leaves the machine.

Read `forge:forge` first; it says how to reach the forge and the rules for writing to it. When
the `pulls` plugin is installed, `pulls:pr-comments` reads and answers threads (review bots
included) and `pulls:debug-ci` explains a red run; use them for the steps below.

## Files

Both live in `${CLAUDE_CONFIG_DIR:-$HOME/.claude}/workflow-watch/` and are named after
`$CLAUDE_CODE_SESSION_ID`. Each one has a single writer.

| File | Writer | Holds |
|---|---|---|
| `<session>.json` | you | the request: `pulls` (each `number`, `branch`, `worktree` or `repo`), `handledThrough`, `pending` |
| `<session>.events.json` | the mod | what it has seen of each pull request, and numbered `events`, each naming its `number` |

Never edit the events file. To stop watching, delete the request file; the mod then removes its own.

## Starting

1. Find the pull request through `forge:forge`. Find its checkout first, in this order:
   - the pull request the user named (`owner/repo#42`, a URL), and the checkout of its branch if
     there is one;
   - the branch of the checkout the work happened in, which may be a worktree such as
     `../<repo>-worktrees/<name>` beside it (or under `<repo>/.claude/worktrees/` for older
     ones), not the session's directory; `git worktree list` names them all;
   - the current branch, when the session's directory is inside a repository;
   - when it is not, the git checkouts right below the session's directory: pick the one the
     conversation was about, or ask as `workflow:orchestrate` ("Ask the user") says.

   Run the forge CLI inside that checkout, or pass `--repo` (`-r`). If there is no pull request,
   offer to open one and stop here.
2. Note the checkout's absolute path (`git -C <checkout> rev-parse --show-toplevel`). The session's
   directory moves in and out of worktrees, so never rely on it later.
3. Write the request file, one entry in `pulls` per pull request:

   ```json
   {
     "pulls": [{ "number": 42, "branch": "feat/42-timezones", "worktree": "/abs/path" }],
     "handledThrough": 0,
     "pending": []
   }
   ```

   With no local checkout, leave out `worktree` and name the repository as `host/owner/repo`
   instead: `"repo": "github.com/acme/app"`. The mod reads the repository from `worktree` first,
   then `repo`. Entries may live in different worktrees and repositories.

   **A stack:** when the user asks to watch a stack (`gh stack`, "watch the whole stack"), list it
   with `gh stack view --json` inside one of its checkouts and add an entry for every branch with
   an open pull request. Do the same for each further stack named. A pull request added to a
   stack later is not picked up on its own: add its entry when the user asks, or when you push it.
4. Confirm the mod took it. Within about 20 seconds the events file appears, and the band above
   the prompt reads `watching #42` (`watching 5 PRs` for several). Tell the user the watch is on
   and that they can carry on. If the band shows a problem instead (no repository found, no origin
   remote, no `gh` or `tea` login), fix that entry in the request file and check again.
5. **If neither appears** (mods are off, or the session runs headless), say so and fall back to
   `/loop` with no interval. Each iteration reads the pull request through `forge:forge`
   itself and does the tick below, waiting longer between iterations while nothing changes.

To watch another pull request, add an entry to `pulls`; keep the others. To stop watching one,
remove its entry. Starting a fresh watch rewrites the whole file.

## A tick

You are woken by a prompt naming each pull request with news, the events file, and the `seq` range
to handle. Read the events file and take every event whose `seq` is above `handledThrough`; its
`number` says which pull request it is about, and the request's entry for that number gives its
branch and worktree. Work in that worktree.

**`activity`** - new comments, reviews or inline comments. Each item has an `id`, `kind`,
`author`, `url` and a short `excerpt`. Read the full text and its thread through the forge before
judging (`pulls:pr-comments` when installed). Then, for each one:

| The comment | What you prepare |
|---|---|
| points at a real problem | the fix in the worktree, left **uncommitted**, and a short reply saying what changed |
| asks a question | a reply that answers it, citing code where that helps |
| suggests something you think is wrong | a reply giving the reason, with evidence; no code change |
| is praise, an approval or a bot summary | nothing, unless it asks for something |

Check that a fix builds and passes the project's checks before calling it ready.

**`ci`, failed** - follow `pulls:debug-ci` when installed; otherwise find the failing job and read
its log (`gh run view --log-failed` on GitHub; on Forgejo, the Actions log through `fj` or the run's
web page). If the cause is in this branch, prepare the fix uncommitted. If it is flaky or outside
the branch, say so and change nothing.

**`ci`, passed** - CI recovered after a failure. Mention it; nothing to do.

**`ended`** - see [When it ends](#when-it-ends).

Then:

1. Add each prepared item to `pending` in the request file, naming its pull request, for example
   `{ "number": 42, "id": "inline:913", "kind": "reply", "summary": "rename to parse_offset", "draft": "Renamed in the next push." }`,
   or `{ "number": 42, "kind": "fix", "summary": "...", "files": ["src/tz.rs"] }`.
2. Set `handledThrough` to the highest `seq` you handled, even when nothing was worth doing.
   Skipping this leaves the band showing unread events.
3. The `/work` **Needs you** tab lists each pending item, draft included, and sends a push
   notification when it first appears; send none of your own. Answers given there reach you
   together in one message, such as `- Pending reply for #42 (rename to parse_offset): approve`.
4. End the turn with a short list of what awaits approval: each fix with its files, and each reply
   draft quoted in full.

## Approval

Nothing is committed, pushed or posted until the user approves it. They may approve all, some, or
ask for changes. Then:

1. Commit approved fixes following the project's commit conventions, and push. The push makes the
   mod check CI straight away.
2. Post each approved reply on its own, finishing its body with this line, so the mod knows the
   post is yours and does not wake on it:

   ```
   <!-- workflow:watch-pr -->
   ```

   - GitHub inline reply: `gh api repos/<owner>/<repo>/pulls/<n>/comments/<comment id>/replies -F body=@-` (body on stdin).
   - GitHub general reply: `gh pr comment <n> --body-file -`.
   - Forgejo: `tea comment <n> "<body>"`. Forgejo's API has no threaded reply to an inline comment;
     quote the line you answer at the top of the comment instead.
3. Remove what was done from `pending`.

Never merge, close, force-push, dismiss a review or resolve someone else's thread on your own. Do
these only when the user asks for that specific thing.

## When it ends

An `ended` event is about one pull request. "Stop watching it" below means removing its entry from
`pulls`; once `pulls` would be empty, delete the request file instead. The other entries keep being
watched.

**Closed without merging:** tell the user, stop watching it, and leave the branch and worktree as
they are.

**Merged:** the worktree and the local copy of the branch can go, but only when every check below holds.
If any one fails, report which, stop watching it, and touch nothing.

| Check | How |
|---|---|
| The checkout is an extra worktree, never the repository's primary one | `git rev-parse --git-dir` differs from `git rev-parse --git-common-dir` |
| Nothing is uncommitted | `git status --porcelain` prints nothing |
| Nothing local is missing from the pull request | `git rev-parse HEAD` equals the merged head commit (the `ended` event's `commit`) |

When all hold:

1. If the session is inside that worktree, leave it first (`ExitWorktree`, or `cd` to the main
   checkout).
2. `git worktree remove <worktree>`.
3. `git branch -D <branch>`. A squash or rebase merge leaves the branch looking unmerged, so `-d`
   would refuse; the head check above is what makes `-D` safe.
4. `git fetch --prune origin`.
5. Stop watching it and tell the user what was removed.

In a stack, merging the bottom pull request often retargets the next one onto the base branch;
that shows up as activity or a CI run on the next one, not as an event to act on by itself.

## Stopping early

When the user asks to stop, delete the request file and confirm. Pending fixes stay in the
worktree, uncommitted, for the user to keep or discard.
