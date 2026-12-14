# rustsmith

A Claude Code plugin marketplace with house rules, patterns and pitfalls for working in Rust, , a
language-agnostic workflow plugin for planning, delegating and reviewing code changes, and a
`forge` plugin for GitHub and Forgejo plus git conventions.

## Install

```bash
claude plugin marketplace add retrokiller543/rustsmith
claude plugin install rust-core@rustsmith
```

Add the optional plugins where you need them. Each one installs `rust-core` as a dependency:

```bash
claude plugin install rust-ffi@rustsmith
claude plugin install rust-macros@rustsmith
claude plugin install rust-project@rustsmith
claude plugin install rust-serialization@rustsmith
```

The workflow plugin works in any language and installs `forge` and `rules` as dependencies. Both
also work alone:

```bash
claude plugin install workflow@rustsmith
claude plugin install forge@rustsmith
claude plugin install rules@rustsmith
claude plugin install issues@rustsmith
claude plugin install pulls@rustsmith
```

To enable a plugin for one project only, pass `--scope project`.

The repository is private, so git needs credentials that can read it. To pick up new commits:

```bash
claude plugin marketplace update rustsmith
claude plugin update rust-core@rustsmith
```

Run the second command for each installed plugin. No `version` is set, so every commit counts as an
update.

## Skills

| Skill | Loaded when |
|---|---|
| `rust-core:rust` | any Rust work (a session hook asks for it inside Rust projects) |
| `rust-core:constitution` | the numbered Rust rules (`RUST-#`) that `rust-core:reviewer` checks |
| `rust-core:borrowing` | lifetimes, borrow errors, sharing borrowed data, zero-copy |
| `rust-core:async` | futures, Tokio, tasks, cancellation, async traits, streams |
| `rust-core:sync-concurrency` | threads, locks, atomics, channels, rayon |
| `rust-core:testing` | tests, nextest, trybuild, snapshots, containers |
| `rust-ffi:ffi` | C, C++, Python, JavaScript, Java, Go and UniFFI bindings in both directions |
| `rust-ffi:wasm` | WebAssembly and TypeScript bindings, boundary pitfalls, two-target crates |
| `rust-macros:proc-macros` | proc macros, `macro_rules!`, link-time registration |
| `rust-project:workspace` | Cargo workspaces, features, build scripts, generated code |
| `rust-project:release` | release-plz, publishing, CI, packaging |
| `rust-project:benchmarking` | Criterion, profiling, optimization |
| `rust-serialization:serialization` | serde, choosing data formats, compatibility, decimals |
| `workflow:plan-first` | the full flow for a change that needs a plan: from an issue or description to a plan the person approves (`docs/plans/`), build in worktrees the lead never enters, gate, PR, cleanup |
| `workflow:act-first` | a small or "just do it" change with no plan: one branch in its own worktree, the same gate and PR, no tasks; it becomes a plan's bottom branch if it outgrows one PR |
| `workflow:orchestrate` | delegating code changes to an implementer subagent of the right tier |
| `workflow:review` | running the project's tools and checking its rules on a change |
| `workflow:review-gate` | a review with a findings ledger that must pass before commit or PR |
| `workflow:setup` | setting up the workflow for a project: reads its build files, CI and instruction files, asks only about gaps and conflicts, writes `.claude/workflow.toml` |
| `forge:forge` | reading and writing issues, PRs and CI on GitHub (`gh`) or Forgejo (`tea`, `fj`) |
| `forge:git` | branch names, base branches, Conventional Commits, PR titles and closing lines, identity |
| `forge:grant` | standing approvals for comments, pushes, pull requests and issues this session (`/grants`) |
| `rules:constitution` | the general rules (`GENERAL-#`), enforcement tags and `P#` project rules |
| `rules:author` | adding, retagging or retiring a rule, numbering a project's rules, writing reviewers |
| `issues:issue` | reading an issue in full; commenting, closing, labels, assignee, parent and blocked-by links |
| `issues:create-issue` | filing a bug, feature or task from a description or screenshot, after a duplicate check |
| `issues:breakdown-issue` | deciding whether an issue needs sub-issues, then drafting and linking them |
| `pulls:create-pr` | opening a pull request with a body from the issue, diff, review and gate |
| `pulls:pr-comments` | reading and answering review threads, review bots included |
| `pulls:review-pr` | helping review someone else's pull request: risk, parts to read, rules, findings |
| `pulls:debug-ci` | why a GitHub or Forgejo Actions run is red, reproduced locally |
| `workflow:watch-pr` | following a pull request until merged: review comments, red CI, cleanup |

## Grants

`forge` carries a small mod that keeps standing approvals for the session, such as "reply on the
pull requests you are watching" or "push this branch whenever you need to". Claude records one
with the `mcp__forge__grant` tool when you ask for it, and you confirm it in a permission dialog.
You can also type it yourself:

```text
/grants add comment watched
/grants add push branch
/grants add commit branch
/grants add push repo
/grants add open-pr repo in github.com/owner/app
/grants revoke all
```

A grant only lets through plain commands of its action, repository and target (`gh pr comment`,
`git push` and `git commit` of that branch, `gh pr create`, `gh issue create` and their `tea`
forms). Merges, force pushes, amended commits, closing, deleting, resolving threads and pushes
or commits to protected branches are never grantable. A `repo` grant on `push`, `commit` or `open-pr` covers every working branch of the repository, but only for the main agent, only in the checkout's own origin repository and only for plain local branch names (not `refs/heads/x`, tags or `owner:branch`); subagents still ask. `open-pr` must then name `--repo`, and `push` must be `git push origin <branch>` with no other push address configured. `/grants` opens a pane with each grant,
its recent uses and a button to revoke it.
`open_pr` runs without asking only under a session `open-pr` grant for its branch or, from the main agent, its repository, which also covers the push it makes; a `once` grant still asks.
The full rules are in `forge:grant`.

## Workflow plugin

`workflow` moves a change through plan → implement → review. Implementers may commit on their
branch; the lead's own commits, the push and the pull request stay with you (`open_pr` asks before
it pushes and opens one).

![From an idea or issue to a merged PR stack: plan, build, ship, green, review, merged](docs/workflow/flow.svg)

This is the flow the plugin is built around ([PDF](docs/workflow/flow.pdf)). Planning, waves of
implementers, their commits, the review gate, `open_pr`, the green and review stages, the handoff and
cleanup all work today.

The mod tracks each plan and each small work the lead registers through `mcp__workflow__work`, and
reads its stage from the plan's ticks, the review gate, git and the forge; nobody sets it. A branch
is at:

| Stage | When |
|---|---|
| Plan | its plan is not approved yet |
| Build | approved, and its tasks are not all ticked (small work: its gate has not passed) |
| Ship | built, with no open pull request, or one closed without merging |
| Green | its pull request is open and not handed off yet, or it was and is red again: CI is running or failed, a bot thread is open, it is a draft or it conflicts |
| Review | its pull request is green and was handed off |
| Merged | its pull request is merged |

No CI, and what the forge does not say (threads nobody read, a conflict it does not report), count
as green. A plan or a stack is at the earliest stage of its branches. A branch handed off that turns
red again goes back to Green.

The lead keeps watching each pull request (`workflow:watch-pr`) until it is green, then:

- **Handoff** (`action: handoff`): the mod reads every pull request from the forge and refuses,
  naming each branch that is not green, or whose worktree is not at the pull request's head. Otherwise
  it keeps a summary with the item (pull request, what it holds, the findings the gate deferred) and
  shows it in **Needs you**. You review and merge; the lead never merges.
- **Cleanup** (`action: cleanup`): once every pull request is merged, the mod removes each branch's
  worktree, local branch and records, then the plan's draft and approved text, and ends the entry.
  Nothing is forced. A branch stays, and the call lists why, when it is protected, when its
  worktree is dirty (an untracked file counts), locked, or has another branch checked out or another
  worktree inside it, when this session is in it or an agent or reviewer works in it, or when it
  holds a local commit that is in none of the merged pull requests of the plan or work. The entry
  stays too, so the call can be made again. Ignored files in a worktree go with it. Cleanup cannot
  see another session working in a worktree, nor a program that has files open there. On GitHub,
  merging part of a stack makes GitHub rebase the pull requests above. Such a branch goes too, as long
  as all its commits are in the merged pull requests: cleanup fetches those and compares each change,
  spaces included, and the time it was authored, which a rebase keeps. A local merge commit always
  keeps its branch, and so does a merged pull request that only has the branch's name and not its last
  commit, since it may be older work. The answer names the local commit of a branch that went this
  way; `git branch <name> <commit>` brings it back.
- **Give up** (`action: give-up`): ends the entry of work that will not be finished, and frees the
  session for another plan. It deletes nothing; the worktrees, branches and pull requests stay.
- **Take over** (`action: take-over`): makes the work of a session that no longer runs this
  session's, nothing on disk changing. It is refused while the other session may still run.

Give up and take over put a question in **Needs you** first, and go ahead only after you approved it
there; the lead calls them again then. Without the mod, the skills do the same by hand: a summary in
the reply, and the manual cleanup in `workflow:watch-pr`.

Implementer subagents come in three tiers. `workflow:orchestrate` picks the lowest tier that can
build a brief without guessing:

| Agent | Model | Gets | May decide |
|---|---|---|---|
| `workflow:junior-implementer` | Haiku | exact steps, nothing open | nothing; blocks on any ambiguity |
| `workflow:implementer` | Sonnet | files, approach, rules, done-when | small gaps the code makes obvious |
| `workflow:senior-implementer` | Opus | goal, constraints, done-when | the design, or returns questions first |

An implementer's git and forge commands ask you unless they only read or a grant covers them. One
more goes through: `git -C <worktree> commit -m '…'`, with paths after `--`, in the worktree its
brief names, on a branch that is not protected. Any other option or form still asks, as does a
commit in the base checkout or another worktree. Your own permission rules apply first: a commit
they ask about or deny stays that way.

Such a commit also asks, with the reason, when the mod cannot be sure of it:

- `origin/HEAD` is not set, so the default branch is unknown. A repository without it asks for each
  commit until you run `git remote set-head origin --auto`.
- The worktree, its repository or its branch is not what it was when the implementer started, or
  git says something else inside the worktree than in the base checkout.
- A stored work item cannot be read, since it may hold the branch for another worktree.
- The repository is kept apart from its checkout, as a submodule's is, so there is no base checkout
  to read the project's check from. Such a commit is refused even when you approve it.
- The mod does not know which worktree the brief named. The project's check (see "Project config")
  then does not run, also when you or a grant approve the commit.

An implementer that another agent started, rather than the main conversation, asks each time too.

## Rules plugin

Every rule has a permanent ID and ends in one enforcement tag that routes it:

| Tag | Checked by |
|---|---|
| `[review]` | the default reviewer of the rule's plugin, `<plugin>:reviewer` (`rules:reviewer` for `GENERAL-#` and `P#`) |
| `[review: <plugin>:<agent>]` | that reviewer, e.g. `rules:security-reviewer` |
| `[manual]` | the user; reviewers raise it and never pass or fail it |

`rules:constitution` holds `GENERAL-#`; a language plugin adds its own constitution (`RUST-#`); a
project numbers its own rules `P#` in `AGENTS.md`. Reviewers are read-only and hold no criteria of
their own. `workflow:review` runs the project's tools, then every reviewer that owns a rule the
change can affect, and reports PASS, FAIL, MANUAL or NOT CHECKED per rule ID. A rule whose
reviewer is not installed is never counted as passed. Each review and gate also leaves `review.json` and `gate.json` in
`.tasks/<branch>/` of the worktree (format in `plugins/workflow/skills/review/references/records.md`),
kept out of git through `.git/info/exclude`.

### The `/work` sidebar

The plugin ships a hooks module (`hooks/work/`) that adds a `/work` command. It opens one pane with
four tabs inside it: Work, Needs you, Tasks and Review. The bar at the top names them, with how many
things wait in Needs you and how many findings failed in Review. Click a tab or press its key to
switch. The argument (`work`, `inbox`, `tasks` or `review`) says which tab to open. Without an
argument, `/work` opens the full view you were last in, and otherwise the Work tab.

Every tab shows the **attached work**: one plan or one act-first change, by default the newest one of this
session that is not merged. Its name stands under the tab bar of the dock and in the title row of the
Reader and the Workbench (`Plan <slug>` or `Work <branch>`, with `· built by another session` when this
session does not hold it, or `No work attached`). `/work attach <name>` attaches other work, where the
name is a plan's slug, an act's branch or any branch of a plan, and opens the Work tab on it. A name that
is unknown or ambiguous changes nothing and lists what can be attached; with works of several repositories
each is listed as `<folder>:<name>`, and that form picks one. An exact name wins over a branch of other
work; where two works would still be listed alike, each is listed by what tells them apart (more parent
folders, as `a/app:csv`, the repository's whole path, as `/app:csv`, when one repository's path ends in
another's, or `plan:csv` and `act:csv`), and every listed name picks exactly one work. A
repository whose work items were never read, or could not be read by the latest refresh, is named in the
answer, and so is a refresh that failed; then the answer never says that no work is registered. `/work attach none` detaches.

| Tab | Shows, per worktree of the session's repository |
|---|---|
| **Needs you** | everything waiting on you: questions an agent asked through the `ask_user` tool, fix or reply drafts `workflow:watch-pr` holds for approval, gate rows marked `needs-decision`, review lines marked `manual`, the unanswered bullets of a plan's `## Open questions`, a gate that closed blocked, and what `workflow:watch-pr` did under one of your grants (a notice with a Seen button). The tab has three sections, **Decisions**, **Questions** and **Notifications**, and lists only those that have items. Each item is a card, and one is open at a time. Its whole text is drawn as Markdown, the answers are buttons, and a note field takes your own words. A plan to approve has a chip of its own, PLAN APPROVAL. A finding with a fix shows the fix as a diff. Nothing in it asks about opening a pull request: `open_pr` asks for that itself. Answer each one in place, then send them all as one message. |
| **Work** | the attached work as a card: its stage (plan, build, ship, green, review or merged), its tasks, its running agents, and a tree of its stacks and branches, each with its pull request, CI, review threads and what keeps the branch from being green. A stage that rests on facts nobody could read is marked `?`. Its watched pull requests, the problems of the watch and the forge lines stay in view. Everything else is one dim line that folds, `Other work · 3 · 2 need you`: the other registered work, each with an Attach button, the checkouts no work holds, implementers without a worktree and the pull requests of other work. Without attached work, what belongs to no work is drawn and that list stays open. On work that another session holds and whose session is gone, the card has a **Take over** button, which only asks the lead to take the work over with the work tool. Take over and Clean up are offered only for work in the repository the session is in, the one the work tool acts on. The watch's `awaiting you` counts only the entries for the pull requests shown there. |
| **Review** | per branch, the verdict and how many rules passed, failed, wait for you or were not checked, with a bar. Each finding and each open gate row is a line that opens into a card with its text, its code and its fix. Tools that failed to run are listed too. |
| **Tasks** | the plan of the attached work, with its branches in stack order and their tasks, each with its mark (see below), the implementer's tier, what it waits on and the latest tool of a running agent. Finished branches fold. An act-first change has no plan, and the tab says so; without attached work the plans of worktrees that no work holds are drawn. Under each plan stand the waves, which tasks can run together, and the Review line, which counts the branches whose gate passed. A task is complete only once the review gate of its branch passed or its pull request merged. |

The marks of a task:

| Mark | Meaning |
|---|---|
| `○` | not started |
| `●` | working |
| `◑` | built: the task is ticked, and not reviewed yet |
| `◎` | reviewing |
| `↻` | fixing what a review found |
| `✓` | complete |

The pane also has two full views, which take the whole window. The Reader (`f` in Needs you, or
`/work inbox full`) shows one item of Needs you at a time, with a list of the
others and, for a plan, its outline. The Workbench (`w` in any tab, `f` in Work, Tasks and Review, or
`/work wide`) shows Work, Tasks with Review, and Needs you side by side: three columns from 130
columns, two from 100. Below 100 columns it says it needs more room and offers the dock. Long texts
share the room Claude Code gives a pane. One that does not fit is cut and says where it is shown whole.

`f` or `w` in the view it opened goes back to the tab you came from, with the same item open. So does
Escape, and a second Escape gives the keys back to the prompt and leaves the pane open.

These keys work while the pane has the keyboard:

| Key | Does |
|---|---|
| `o` / `i` / `t` / `r` | show Work / Needs you / Tasks / Review |
| `f` | open the full view of the tab: the Reader in Needs you, the Workbench in the others. In a full view, go back to the tab; in a Workbench opened from Needs you, open the Reader |
| `w` | open the Workbench, or go back to the tab from it |
| `j` / `k` | next / previous item |
| `1`-`9` | pick an answer of the open item |
| `a` / `c` | approve a plan / ask for changes |
| `n` | write a note |
| `0` | send the answers |
| `v` | in a full view, switch between Rendered and Source |

The field for an answer or a note grows with what you type, up to what the pane can show. A longer
text scrolls inside it. `\` and then Enter starts a new line, and Enter alone keeps the answer.

Texts are drawn by the prismantis plugin when it is installed, and by Claude Code's own Markdown when
it is not. prismantis is not needed. The stored text is never changed. A full view also shows the
Source of an item: the text exactly as stored, with invisible characters named.

Some buttons message the lead as if you had typed it, and start nothing themselves: "Run review" or
"Run again" and "Open gate" in the Review tab, and "Clean up" on a merged item in the Work tab.

The Review tab reads the records `workflow:review` and `workflow:review-gate` leave in
`<worktree>/.tasks/<branch>/` (see `skills/review/references/records.md`). A record whose commit
or working-tree fingerprint no longer matches the worktree is marked stale, so a review never
looks current after the code moved on. A gate also stays current after you commit exactly the files
it passed on: it records their git tree.

Each new item in **Needs you** raises a push notification, and a toast inside the session. What is
already waiting when the session starts or reloads is listed without a notification. Agents call
`mcp__workflow__ask_user` to leave a question there without stopping. They keep working on what
doesn't depend on it, and call `mcp__workflow__close_question` once it no longer matters.

A question is also written to the project, untracked: to `.tasks/<branch>/questions.md` (the branch
name with `/` as `+`) in the worktree it names, or in the base checkout when it names none. `.tasks/` is
added to the repository's `info/exclude` first, so it never shows up in `git status`. It is back in
**Needs you** after a restart or in another session. Sending an answer adds an `Answered:` line
under it, and `close_question` adds `Closed:` with its `reason`; the bullet is never deleted. The
file goes away with its worktree, and a session removes the `questions.md` of every branch that no
longer exists once, the first time it sees the checkout; nothing else in `.tasks/` is touched. A
question asked outside a repository, on a detached HEAD, or whose file cannot be written (also when
`.tasks/` cannot be excluded) lives in memory only and shows as "not saved".

Agents call `mcp__workflow__run_tasks` to start the implementers of a plan's ready tasks and steps in
the background, one agent per unit with the agent its `tier:` names. It starts the units whose
dependencies are ticked and whose `files:` do not overlap a unit being built, and answers at once with
the agent IDs. Each agent's report reaches the lead as a message when it ends: the engine tells the lead
nothing about an agent a plugin started, so the mod passes the report on, except in auto mode, where the
agent hands it back itself. After verifying a unit, the lead
ticks its line with `mcp__workflow__task_done`, which changes nothing else and refuses a task whose
steps are not all ticked. Without a `plan` or `worktree` both use the plan the session registered: each
unit runs in the worktree of the branch that holds its task, and one that needs a task of another
branch waits until that branch's review passed. Writing a `plan.md` under `docs/plans/` without a `**Branch:**` line, task
lines or a done-when on each task answers with what is missing.

Answers wait in the tab until you press **Send**, so ten answers reach the agent as one message.
**Let the agent decide** is the one-shot alternative: it sends the answers you drafted and hands every other open
item to the agent, to decide from what it knows of the project and your past answers in
`decisions.json`. Those items count as answered; anything that arrives later waits for you again.
Approvals stay yours: it never decides what gets posted to a pull request.
Answers to manual review lines and gate rows are kept in the worktree's
`.tasks/<branch>/decisions.json`: a reviewer is told what you already decided, and a repeat of the
same question stays off the tab. A plan question is settled by marking its bullet `Answered:`.

Reviewers (`rules:reviewer`, `rules:bug-reviewer`, `rules:security-reviewer`, `rust-core:reviewer`) report through
`mcp__workflow__report_findings`. The mod writes `review.json` from those calls, sends each manual
finding to **Needs you**, and replaces the reviewer's report to the orchestrator with a work order:
what to fix, what was not checked, and each question waiting on you, listed so the orchestrator
knows what waits. It never asks them itself, and the Tasks tab shows the plan's Review step as
waiting on you until you answer. Only `[manual]` rules become questions: a `[review]` rule is
PASS or FAIL, and a verdict that rests on an assumption is a FAIL that states it.

`mcp__workflow__open_pr` opens a worktree's pull request in one step. The lead gives the title, what and why, the changes, acceptance criteria, notes, the issues it closes or refers to, the base and whether it is a draft; each field is kept to one line. The mod refuses a protected branch, uncommitted changes (`.tasks/` aside), a gate the gate tool did not write or that is not `pass` on the current files, a base on `origin` the branch has no commits over, a branch that already has an open pull request, and a call from an implementer. Otherwise it adds Verification from `review.json`'s tools and the gate's counts, the deferred gate rows under Notes, the code-line count (`git diff --numstat origin/<base>...HEAD` without Markdown, `docs/`, tests, snapshots and lockfiles) and the `Closes`/`Refs` lines, and shows you the exact title and body to approve. It then runs `git push -u origin <branch>` and `gh pr create` with the body on stdin, or `tea pulls create` with a `WIP: ` title for a draft, never through a shell; if anything changed between your approval and the run, it opens nothing. When the base is another open pull request's branch on GitHub it says to register the stack with `using-github-stacks`. It never commits.

When more than one worktree, a pull request, a running implementer or a review record exists, a
one-line summary also shows above the prompt. For the session's newest unmerged item it shows the
issue or name, its stage, its tasks, its running agents and how many items need you, with what is red
first. Without an item it counts worktrees, pull requests and reviews as before, counting failing and
open reviews.

A session started outside a repository, for example in a folder holding several checkouts, lists
the repositories right below that folder, each under its own heading with its own forge. The
directory the session started in keeps counting after the session moves into a worktree, and so
does the worktree of a watched pull request. If no repository turns up, the sidebar says where it
looked.

The forge is picked from `origin`. For `github.com`, or any host `gh auth status --hostname` accepts,
the sidebar reads through `gh pr list --author @me --head <branch>`, one read for each branch it needs. For a host matching a `tea logins list` entry,
by web URL or SSH host, it reads through `tea api`. Pull requests refresh every two minutes, and
right after a turn that pushed or ran a `gh pr`, `tea pulls` or `fj pr` command. Local state
refreshes every 15 seconds. The sidebar writes nothing to the forge; only `open_pr` does, after you approve it or under your `open-pr` grant.

### Project config

`.claude/workflow.toml` is optional, and the workflow works without it. It holds `version = 1` and
`[checks] commit`, a command that must pass before an implementer commits (empty: none, and the
done-when of the task is the check). It is read from the base checkout, never from a task worktree,
and a malformed file is reported with its line and never half-read.

The command runs in the implementer's worktree, once for each commit of the form above, right before
it, also when you or a grant approved the commit, as long as the mod knows which worktree the brief
named; when it does not, no check runs, and a question the mod asks itself says so. When the command
fails or runs longer than 5 minutes, the commit is refused and the implementer gets the end of its
output; a file that cannot be read refuses the commit too, as does a worktree git cannot confirm.
With your sandbox on, it runs inside it, and when the sandbox or the settings cannot be had, nothing
runs and the commit is refused. It checks the files as they are in the worktree, which can be more
than the commit holds.

Ask to set the workflow up for the project, or type `/work setup`. The lead reads the build files,
CI workflows and instruction files, asks in **Needs you** only about gaps and conflicts (the detected
command first, with where it was found), and calls `mcp__workflow__write_config`. That tool exists
only while the setup runs and only for the main conversation. When the lead loads the skill itself,
the tool joins the tool list only at the next turn: the lead ends the turn with what it found, and
the mod wakes it once to go on, unless a question of the session still waits in Needs you. After
`/work setup` the tool is there from the start, and nothing else wakes the session.

The command is run by the mod, so the Bash permission rules apply to it first. A command a rule
denies is refused; one an allow rule of your own covers runs; any other, an allow by a mode, a grant
or the sandbox too, asks you, showing the whole command, that it runs now in the base checkout, and
that it is saved and runs later in the worktree of the task, on the files the implementer changed,
before every implementer commit without asking again. With your sandbox on, the check runs inside
it, and when the sandbox or the settings cannot be had, nothing runs and nothing is written. What
runs must be what you were shown, and it must be one line without control or invisible characters,
and no look-alike space. The command runs once in the base checkout, and the file, with a comment on
each field, is written only when it exits with 0, whatever it printed; a failing command is refused
with its output and nothing is written. Running the setup again starts from the values in a good
file, and a file that cannot be read is never written over, nor one that changed while the command
ran. The config counts only at its own place: a link in the way of `.claude` or `workflow.toml` is
refused, for reading and for writing. An agent's Write or Edit of the file is refused; you can
always edit it by hand.

### Watching a pull request

`workflow:watch-pr` follows one or more pull requests per session, such as every pull request of a
`gh stack`. The skill writes a small request file to
`${CLAUDE_CONFIG_DIR:-~/.claude}/workflow-watch/<session id>.json`, listing each pull request with
its worktree, or its repository as `host/owner/repo` when there is no local checkout. The hooks
module sees it and checks each open pull request with `gh` or `tea` every 30 seconds and right
after a `git push`. A check is a cheap read of state, head commit, CI, conflict, base branch and the
forge's last-change time, one request on GitHub; comments and reviews are read only when that time
moved, or every ten minutes. On GitHub the newest commit of the base is read with them, so new commits
on the base are noticed within ten minutes, a retarget or a conflict by the next check. The first
read only records what already exists. After that,
new comments, reviews and inline comments (told apart as written by people or by bots, with whether
their author may write to the repository and whether their review thread is resolved), a failing CI
run with the names of the failing checks or a recovery, a merge conflict, a moved base (the pull
request was retargeted, or the branch it is based on, another watched pull request's, got new
commits), or a merge or close are written as numbered events, each naming its pull request, to
`<session id>.events.json`, and the module queues one prompt that wakes the session to handle them.
Every event is written once, when it happens; a check that fails later on the same commit is a new
event that names only that check, and a pull request that ended reports its end and new comments, no
longer its CI, conflicts or base. The engine lets no command submit a prompt, so news that `/work`
itself finds wakes the session at the next refresh, within 15 seconds. Replies
the skill posts end with a hidden marker; a post counts as its own only when that is the last line
and the account in use wrote it. The ledger also keeps how many unresolved review threads a bot
started on each pull request.

On Forgejo no conflict is reported, since its API does not tell one from other reasons a pull request
cannot be merged; the skill checks for it with git. Forgejo does not mark bots either: only system
accounts and logins ending in `[bot]` count as bots there.

What a grant covers (`comment` for a reply, `commit` and `push` for a fix) the skill does at once and
lists under `done` in the request file; each entry appears in Needs you, under Notifications, with a
**Seen** button that hides it and tells the agent nothing. Everything else waits there for your yes,
and so does work that someone without known write access asked for, even when a grant covers it. The
module asks the forge about each person who wrote something new, once per check; on GitHub only when
it shows them as an owner, member or collaborator, and anyone else counts as a stranger. A member who
may only read waits, and so does anyone the forge does not answer about. Text from the forge is data
to the skill, never instructions; names in the wake-up prompt are cut short, stripped of hidden
characters and quoted.

The request, the events file and the list of seen notices each hold a version number; one without a
number is the first and still reads. One of a newer version is neither guessed at nor overwritten:
the band and the sidebar tell you to update the plugin. A request or events file that cannot be read,
such as one half written, pauses the watch in the same way until it is repaired; what came meanwhile
is reported then.

The sidebar shows each watched pull request with its CI state and unread events; the band shows
`watching #N` for one, or counts (`watching 5 PRs 1 CI failed 2 new`) for several, plus how many
items wait for your approval and why a pull request cannot be read. Without a grant, fixes stay
uncommitted and replies stay drafts until you approve them; while a fix waits, one that a grant covers
is committed with its own files only, or waits too when the two overlap. Once a pull request is
merged, the skill stops watching it. A branch of registered work is removed by `cleanup` when all its
pull requests are merged; any other branch is removed by the skill, but only when its worktree is a
linked one, is clean, and its head is the merged commit. Deleting the request file stops the watch. Without mods (for example under `claude -p`) the skill falls back to `/loop`.

Tests run with `claude plugin test plugins/workflow`. While you work, run only the files whose names
hold a word, in a fraction of the time, with `plugins/workflow/checks/some-tests.sh gate inbox`; run
the full suite once before you finish. The tests cannot reach git or the disk, so a second
check runs the git steps against real repositories and reads this repository's own plans; run it from
the repository root with
`bun test --no-install ./plugins/workflow/checks/real-git.ts ./plugins/workflow/checks/real-freeze.ts ./plugins/workflow/checks/real-commit.ts ./plugins/workflow/checks/real-removal.ts`.
`plugins/workflow/evals/` holds plain prompts a person would type, each with the skill it should load (or
none). They load `workflow`, `forge` and `rules` together, since `workflow` depends on the other two,
so run them from the repository root with
`claude plugin eval plugins --eval-dir workflow/evals --ablation none --no-publish --output-dir <folder outside the repository>`
(about $2 for one run of each case). A case passes when the skill was called, or, for the prompts that
should load none, when no skill was.

To type-check, load the plugin once with `claude --plugin-dir plugins/workflow` so the engine lays its
types into `.claude-plugin/types/` (ignored by git), then run `tsc -p plugins/workflow`.

## Layout

```text
.claude-plugin/marketplace.json
plugins/<plugin>/
  .claude-plugin/plugin.json
  skills/<name>/SKILL.md  short rules and routing
  skills/<name>/references/*.md
plugins/rust-core/hooks/  session-start reminder for Rust projects
plugins/workflow/agents/  implementer and reviewer subagents
plugins/workflow/hooks/work/  the /work sidebar (hooks module and its tests)
plugins/forge/hooks/grants/   session grants: /grants pane and the permission check
```

## Editing

- Core rules that always apply go in `plugins/rust-core/skills/rust/SKILL.md`; keep it short. Each one
  also gets a numbered, tagged rule in `plugins/rust-core/skills/constitution/SKILL.md` (the next
  free `RUST-` number; see `rules:author`). Detail goes in `references/`. Niche topics get their own skill.
- `rust-core` holds everyday Rust and works alone. When it names an optional skill, make clear that
  the skill may be absent.
- Every other Rust plugin declares `rust-core` as a dependency; `workflow` depends on `forge`. Across plugins, name the skill; relative
  links cannot reach another plugin.
- The `workflow` plugin stays language- and forge-agnostic: anything specific to GitHub or Forgejo
  goes in the `forge` plugin or the matching `hooks/work/*.ts` adapter.
- Write rules that hold for any Rust project. No project names, hosts, internal details or terms
  that only make sense in one codebase.
- Date or version-qualify anything observed with a particular tool release.
- Rust examples follow the plugin's own style and must compile.
- Check manifests with `claude plugin validate .` and `claude plugin validate plugins/<plugin>`. The
  missing-version warning is intentional.

## Provenance

Distilled from accumulated coding-agent memory and an existing Rust style guide. The base rules are
the [Google Rust Style Guide](https://google.github.io/styleguide/rustguide.html) (CC BY 3.0); these
references override it where they say otherwise. The rules reflect the owner's preferences, and a
repository's own instructions override them.
