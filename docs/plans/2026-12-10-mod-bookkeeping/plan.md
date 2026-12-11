# Let the workflow mod do the bookkeeping from plan to pull request

**Branch:** feat/20/21-preload-rules-limits
**Issue:** #17 (epic #20)

## Goal

Agents spend tokens on clerical work the `/work` mod already has the data for: copying
rules into reviewer prompts, writing the gate ledger by hand, working out task waves and
assembling pull request bodies. Questions asked with `ask_user` are lost on restart. Move
that work into the mod, keep the judgement (planning, tiers, fixes, deferrals, the "why"
of a PR) with the model, and keep implementers running checks and reading full output.

The work lands as a GitHub stack of five pull requests, one per sub-issue, in the order
of the task groups below, on top of #19 (which fixes the tab #17 reported). This plan
lives on the first branch of the five; each later branch builds on it and is named
`feat/20/<issue>-<slug>`.

## Acceptance criteria

- A question asked with a worktree is written to the project and is back in **Needs you**
  after a restart or in another session; answering it marks it `Answered:` in the file,
  never deletes it. Writing it does not make `review.json` or `gate.json` stale. (#17)
- A repository can be switched to memory-only questions with `/work questions off`.
- Reviewers start with their constitution preloaded and the project's `P#` rules
  appended; `workflow:review` no longer tells the lead to paste rule text.
- An implementer's commit, push, stash, reset or pull request command is never allowed
  silently: a forge grant lets it through, anything else asks the person.
- The mod writes `gate.json` and `review-findings.md`; the lead only opens the gate, sets
  dispositions and asks for the verify pass, through one tool.
- A manual finding with no exact past decision but a similar one (same rule, similar
  wording, any branch of the repository) shows in **Needs you** with the earlier answer
  offered as a one-press choice. It is never settled without the person.
- `open_pr` builds the PR body from the gate, the review's tools and the code-line count,
  shows the exact title and body for approval (or uses an `open-pr` grant), then pushes
  and opens it on GitHub or Forgejo.
- When the gate passes on a current tree, **Needs you** offers "ready to ship".
- `run_tasks` spawns the implementers of a plan's ready tasks and returns at once;
  `task_done` ticks a task. Spawning implementers with the Agent tool keeps working.
- Writing a `plan.md` without a `**Branch:**` line, task lines or done-whens gets an
  immediate note back to the model.

## Approach

**Questions in the project (#17).** `ask_user` with a worktree appends one bullet to a
questions file in that worktree, uncommitted; the mod never commits.

| The worktree has | File |
|---|---|
| a plan (`findPlan` finds one for its branch) | `docs/plans/<plan>/questions.md` |
| no plan | `docs/plans/questions/<branch, / replaced by +>.md` |
| no worktree given, or questions are off | memory only, the item marked "not saved" |

Format, read by the multi-line bullet reader `plan.ts` already has:

```markdown
- **Q4** (asked 2026-12-10): Does select-all cover only the current page?
  Options: current page · all matching rows
  Context: affects the Table selection model in T3.
  Answered: current page only (2026-12-10)
```

The `questions` atom becomes a cache rebuilt from these files on each local refresh;
`next` is one past the highest `Q<n>` in any file or the atom. Writes per file go through
one queue (the `serially` pattern in `findings/report.ts`). Answers from **Send** add the
`Answered:` line; `close_question` adds `Closed: <reason>`; both settle the bullet.
`fingerprint()` in `records.ts` excludes `docs/plans/*/questions.md` and
`docs/plans/questions/` with git pathspec excludes, and `review/references/records.md`
shows the same command. `/work questions on|off` is kept per repository (keyed by the main
checkout's path) in `$.store`; default on.

**Rules preloaded.** Agent files take `skills:`: `rules:reviewer` and
`rules:security-reviewer` preload `rules:constitution`, `rust-core:reviewer` preloads
`rust-core:constitution`. The existing `agent.spawn` hook appends the `P#` rules (and
un-numbered conventions) from `AGENTS.md`/`CLAUDE.md` at the worktree root and in the
directories the change touches, next to the decisions note it already appends. The review
skill passes the worktree and the change set only. The first task checks in a live session
that a plugin agent's `skills:` preloads the other plugin's skill whole.

**Implementer limits.** A `tool.check` hook on Bash in the workflow mod: for an agent the
run board knows as an implementer, a git commit, push, stash, reset or checkout of files,
or a `gh pr` / `tea pulls` / `fj pr` command, has an `allow` verdict turned into `ask`
unless its reason is a forge grant (`forge grant …`). It works in either chain order:
above forge it sees forge's grant verdict, beneath it forge still turns its `ask` into an
`allow` when a grant matches. Forge gains a `commit` grant action (target: branch).

**Gate ledger in the mod.** A `gate` tool with an `action`: `open` (rows from the current
`review.json`: every fail, manual and not-checked result, IDs `F1…`, state `ledger`),
`decide` (`row`, `disposition`, `reason`; `deferred` and `rejected` need a reason),
`fixing`, `verify` (after the re-review: a row whose rule and file no longer fail is
`resolved`, one still failing `not-addressed`; new failures become new rows), and
`close` (`pass` when every row is settled and verified, else `blocked`). The mod stamps
`head` and `fingerprint`, writes `gate.json` and regenerates `review-findings.md` on every
action. The skill shrinks to when to call each action and how findings are judged.

**Similar decisions.** Every decision is also kept in `$.store`, keyed by repository, so
it outlives the worktree. For a manual finding with no exact decision, the mod scores past
decisions of the same rule ID by word overlap (Jaccard on lowercased words of three
letters or more, threshold 0.5) and puts the best one on the **Needs you** item as a
shorthand: "Same as before: <answer>". The reviewer's prompt no longer lists every past
decision, only exact matches.

**open_pr.** Input: `title`, `why`, `changes` (lines), optional `notes`, `issues`
(closing and referenced), `base`, `draft`. `tool.check` refuses a protected branch, a
dirty tree, an existing PR for the branch, or a gate that is not `pass` and current; else
it answers `ask` with the full title and body, or `allow` under an `open-pr` grant. The
body adds Verification from `review.json`'s tools and the gate counts, deferred rows under
Notes, and the code-line count (`git diff --numstat <base>...HEAD`, excluding Markdown,
`docs/`, test directories and files, snapshots and lockfiles). `tool.run` pushes with
`git push -u origin <branch>` and runs `gh pr create` or `tea pulls create`. A base that
is another open PR's branch on GitHub returns the link and tells the lead to register the
stack with the stacks skill. The **Ready to ship** item shows for a worktree whose gate is
`pass` and current and whose branch has no PR; its shorthands are "Commit, push and open
the PR", "Commit only" and "Not yet".

**Task waves.** `run_tasks` takes the plan path (or a worktree) and optional task IDs. It
reads tasks with `parsePlan`, picks the unticked tasks whose `depends on` are ticked,
holds back any whose `files:` overlap an earlier pick, and spawns each with
`$.agent.spawn` in the background: `subagentType` from its tier, the prompt the
orchestrate brief for a plan task (plan path, task ID, absolute worktree). It returns the
agent IDs at once; reports reach the lead as background agents' do, and the lead verifies
as today. `task_done` ticks one task line. The plan check is a `tool.call` hook on Write
and Edit of `docs/plans/*/plan.md` that adds `context` naming what is missing.

## Rules check

- GENERAL rules on tests — every behaviour change ships with a `claude plugin test` test;
  the live-session checks are recorded in the task, not instead of tests.
- GENERAL rules on errors — a failed file write in `ask_user` keeps the question in
  memory and says "not saved" in the tool result instead of failing the call.
- GENERAL rules on compatibility — `gate.json`, `review.json` and `decisions.json` keep
  `version: 1`; a gate written by an older skill still reads. Questions already in the
  atom are written to the project on the first refresh after upgrade.
- Forge's rule that nothing is written to a forge without approval — `open_pr` asks with
  the exact text or runs under a recorded grant; the mod never commits.
- `[manual]` rules — never settled by a similar-decision match; the match is a
  suggestion the person presses.

## Files to touch

- `plugins/workflow/hooks/work/inbox/questions.ts`, `inbox/collect.ts`, `inbox/answers.ts`,
  `inbox/register.tsx`, new `inbox/store.ts` (questions files)
- `plugins/workflow/hooks/work/records.ts`, `local.ts`, `register.tsx`
- `plugins/workflow/hooks/work/findings/report.ts`, `findings/model.ts`, `decisions.ts`,
  new `findings/similar.ts`
- new `plugins/workflow/hooks/work/gate/` (tool, ledger model, markdown)
- new `plugins/workflow/hooks/work/ship/` (`open_pr`, body, ready-to-ship item)
- new `plugins/workflow/hooks/work/tasks/` (`run_tasks`, `task_done`, plan check),
  `plan.ts`
- `plugins/workflow/types/index.d.ts`
- `plugins/forge/hooks/grants/` (`spec.ts`, `intent.ts`, `model.ts`: the `commit` action)
- agent files: `plugins/rules/agents/*.md`, `plugins/rust-core/agents/reviewer.md`
- skills: `workflow:review`, `review-gate`, `implement`, `orchestrate`, `plan`,
  `review/references/records.md`; `README.md`
- tests next to each, under `hooks/work/tests/` and `plugins/forge/hooks/grants/tests/`

## Open questions

- **File the issues?** (user) An epic, "Workflow: let the mod do the bookkeeping from
  plan to pull request", with #17 and four new sub-issues, one per PR below (drafts in the
  session). Their numbers replace `#17` in the Issue line and name the later branches.
  Answered: filed as epic #20 with #17, #21, #22, #23 and #24 (2026-12-10)
- **Stack on #19?** (user) PR 1 changes the same inbox files as #19, so it is based on
  `fix/17-needs-you-questions` and the stack starts with #19.
  Answered: yes, stacked on #19 (2026-12-10)

## Tasks

PR 1, #17: questions in the project

- [x] **T1 — Questions files and the atom as their cache** (GENERAL tests, errors) —
  files: `inbox/questions.ts`, new `inbox/store.ts`, `inbox/answers.ts`,
  `inbox/collect.ts`, `inbox/register.tsx`, `local.ts`, `records.ts`,
  `review/references/records.md`, `types/index.d.ts`, `README.md`; reuse: `findPlan` and
  `openQuestions` in `plan.ts`, `serially` from `findings/report.ts`, `writeRecord`'s
  write-then-rename; done when: tests show a question written to the plan's
  `questions.md` and to the branch fallback, read back after the atom is cleared,
  `Answered:` and `Closed:` written on send and close, ids continuing past the files'
  highest, a write failure answering "not saved", and the fingerprint unchanged by a
  questions file
- [x] **T2 — `/work questions on|off` per repository** — depends on: T1; files:
  `register.tsx`, `inbox/store.ts`; done when: a test shows `off` keeps a new question in
  memory only and `on` writes it

PR 2, #21: rules preloaded, implementer limits enforced

- [x] **T3 — Preload constitutions, append P# rules at spawn** (GENERAL tests) — done when:
  `claude plugin test plugins/workflow` passes with tests showing the appended `P#` block for
  a root and a nested `AGENTS.md`, and a live review run shows reviewers citing constitution
  and `P#` rule text the lead never sent
  - [x] **T3.1 — Project rules reader** — tier: junior; files: new
    `plugins/workflow/hooks/work/findings/project-rules.ts`,
    `plugins/workflow/hooks/work/plan.ts` (only add `export` to `function prose`), new
    `plugins/workflow/hooks/work/tests/project-rules.test.ts`; copy: `bullets` and `prose` in
    `plan.ts` to read bullets, `decidedNote` in `findings/report.ts` for the note,
    `tests/plan-questions.test.ts` for the test style; adds:
    `export type ProjectRule = { id: string; text: string; tag: string; file: string }`
    (`text` is everything after `**P<n>** `, tag included);
    `export function readProjectRules(file: string, text: string): ProjectRule[]`: takes
    `bullets(prose(text))`, keeps the bullets matching `/^\*\*(P\d+)\*\*\s+(.*)$/`, and reads
    `tag` from the trailing `` `[…]` `` with
    `` /`\[(review|manual|review:\s*[\w-]+:[\w-]+)\]`\s*$/ ``, written with one space after
    `review:` (`review: rules:security-reviewer`). A rule with no tag gets `review`.
    `export function isCovering(file: string, touched: readonly string[], prompt: string): boolean`:
    true for a root file (no `/` in `file`). A nested file counts when a `touched` path or the
    prompt holds `<its directory>/`.
    `export function ownedBy(subagentType: string, rules: readonly ProjectRule[]): ProjectRule[]`:
    `rules:reviewer` gets tags `review`, `manual` and `review: rules:reviewer`. Any other
    reviewer gets only `review: <subagentType>`.
    `export function projectRulesNote(subagentType: string, rules: readonly ProjectRule[], files: readonly string[]): string | null`:
    the header line `Project rules, appended by the /work mod:`, then one line per owned rule,
    `- **<id>** <text> (<file>)`. For `rules:reviewer` only, and only when `files` is not
    empty, it then adds `` Un-numbered conventions: read <files joined by ", "> in the worktree and treat each rule in their prose as `[review]`, labelled by file and topic (`AGENTS.md: typed errors`). ``
    Lines are joined with `\n`. It answers null when there is no rule line and no conventions
    line.
    Tests:
    `readProjectRules('AGENTS.md', <text with P1 [review], P2 [manual] wrapped over two lines, P4 [review: rules:security-reviewer], a plain bullet "- Keep functions short.", a fenced block holding "- **P9** …">)`
    → P1 `review`, P2 with text `` Schema changes ship with a reversible migration. — `[manual]` `` and tag `manual`, P4 `review: rules:security-reviewer`; no P9 and no plain bullet.
    `- **P5** No tag here.` → tag `review`.
    `isCovering`: `('AGENTS.md', [], '')` → true; `('CLAUDE.md', [], '')` → true;
    `('crates/api/AGENTS.md', ['crates/api/src/lib.rs'], '')` → true;
    `('crates/api/AGENTS.md', ['crates/apix/src/lib.rs'], '')` → false;
    `('crates/api/AGENTS.md', [], 'Changed: crates/api/src/routes.rs')` → true;
    `('docs/AGENTS.md', ['src/main.rs'], 'Review src/main.rs')` → false.
    `ownedBy` over P1 `review`, P2 `manual`, P3 `review: rules:reviewer`, P4
    `review: rules:security-reviewer`: `rules:reviewer` → P1, P2, P3;
    `rules:security-reviewer` → P4; `rust-core:reviewer` → [].
    `projectRulesNote('rules:reviewer', [P1 from AGENTS.md, P3 from crates/api/AGENTS.md], ['AGENTS.md', 'crates/api/AGENTS.md'])`
    → the header, two rule lines and the conventions line, exactly.
    `('rules:security-reviewer', [P1, P4], ['AGENTS.md'])` → the header and the P4 line only.
    `('rust-core:reviewer', [P1], ['AGENTS.md'])` → null. `('rules:reviewer', [], [])` → null.
    `('rules:reviewer', [], ['CLAUDE.md'])` → the header and the conventions line naming
    `CLAUDE.md`.
    Done when: `claude plugin test plugins/workflow` passes.
  - [x] **T3.2 — Append the note at reviewer spawn** — tier: junior; depends on: T3.1; files:
    `plugins/workflow/hooks/work/findings/project-rules.ts`,
    `plugins/workflow/hooks/work/register.tsx`, new
    `plugins/workflow/hooks/work/tests/project-rules-spawn.test.tsx`; copy: `capture` in
    `record-files.ts` for git, the `agent.spawn` hook in `register.tsx`, `host` and
    `spawnReviewer` in `tests/findings.test.tsx`; adds:
    `export async function projectRulesFor($: EngineInterface, worktree: string, subagentType: string, prompt: string): Promise<string | null>`.
    1. Instruction files are the lines of
       `git ls-files --cached --others --exclude-standard -- *AGENTS.md *CLAUDE.md` run in
       `worktree`, kept when the name is exactly `AGENTS.md` or `CLAUDE.md`, de-duplicated and
       sorted. It answers null when this capture is null.
    2. `touched` is the lines of `git diff --name-only HEAD` plus the lines of
       `git ls-files --others --exclude-standard`. A capture that is null counts as no lines.
    3. Keep the files where `isCovering` holds, read each with
       `$.fs.read(`${worktree}/${file}`)` (a failed read counts as no rules), and answer
       `projectRulesNote(subagentType, rules, covering)`.

    In the `agent.spawn` hook, for a reviewer, compute
    `rules = reviewed === null ? null : await projectRulesFor($, reviewed, e.subagentType, e.prompt)`
    next to today's `decidedNote`. The prompt becomes
    `[e.prompt, rules, decided].filter(note => note !== null).join('\n\n')`, and `e` is passed
    on unchanged when both notes are null.
    Tests use `fakeHost` with these files:
    - `${TREE}/AGENTS.md`: P1 `[review]`, P2 `[manual]`, P4
      `[review: rules:security-reviewer]`
    - `${TREE}/crates/api/AGENTS.md`: `` - **P3** Handlers never panic. — `[review]` ``
    - `${TREE}/docs/AGENTS.md`: P5 `[review]`

    And these commands: `'git ls-files --cached'` →
    `AGENTS.md\ncrates/api/AGENTS.md\ndocs/AGENTS.md\n`; `'git diff --name-only HEAD'` →
    `crates/api/src/lib.rs\n`; `'git ls-files --others --exclude-standard'` → ``.
    Cases:
    - a `rules:reviewer` spawn with prompt `**Worktree:** ${TREE}\nReview the working tree.` →
      `trace.spawned[0]` is the prompt, a blank line, the header, then P1, P2 and P3, and the
      conventions line naming `AGENTS.md, crates/api/AGENTS.md`
    - the same with `docs/guide.md` in the prompt → the P5 line and `docs/AGENTS.md` are
      included too
    - `rules:security-reviewer` → only the P4 line, with no conventions line
    - `workflow:implementer` → the prompt unchanged
    - `'git ls-files --cached'` answering `` → a `rules:reviewer` prompt unchanged

    Done when: `claude plugin test plugins/workflow` passes, existing findings tests included.
  - [x] **T3.3 — Preload constitutions into the reviewers** — tier: senior (it needs a live
    Claude Code session; the outcome decides the text); files:
    `plugins/rules/agents/reviewer.md`, `plugins/rules/agents/security-reviewer.md`,
    `plugins/rust-core/agents/reviewer.md`, `plugins/workflow/skills/review/SKILL.md`,
    `plugins/rules/skills/author/references/reviewers.md`. Steps:
    - Add `skills:` frontmatter: `rules:constitution` to both rules agents and
      `rust-core:constitution` to `rust-core:reviewer`.
    - In a live session with this worktree's plugins, spawn each reviewer with only a
      `**Worktree:**` line and a file list, and check that it quotes its constitution's rules
      word for word.
    - Also check whether a `skills:` entry naming another plugin's skill loads when that plugin
      is installed and is harmless when it is not. `rules:security-reviewer` also owns
      `` `[review: rules:security-reviewer]` `` rules from other constitutions
      (`plugins/rust-core/skills/constitution/SKILL.md:89`). Decide how those reach it: a second
      `skills:` entry, or the lead still pasting just those.
    - Rewrite each agent's description and "Your rules" section: the constitution is
      preloaded, and the `/work` mod appends `P#` rules under
      `Project rules, appended by the /work mod:`.
    - Change review SKILL.md §3 "Run": the lead passes the worktree line and the change set
      only. Without the mod (no `mcp__workflow__report_findings` tool), it pastes the `P#`
      rules and conventions as today. Update `reviewers.md` item 2 to match.
    - If preloading does not deliver the whole skill, stop and report. Appending the
      constitution at spawn then becomes a new step on `project-rules.ts` and `register.tsx`.

    Done when: the report gives the live-check prompts and what each reviewer quoted, the
    lead copies them under `## Deviations`, and `claude plugin test plugins/workflow` still
    passes.
- [x] **T4 — Implementer limits and the commit grant** (GENERAL tests; forge: nothing is
  written to a forge without approval) — done when: `claude plugin test plugins/forge` and
  `claude plugin test plugins/workflow` pass, with tests showing an implementer's
  `git commit` turned from allow to ask, left alone under a forge grant, the lead's own commit
  untouched, and `/grants add commit branch` accepted
  - [x] **T4.1 — `commit` grant action (contract)** — tier: junior; files:
    `plugins/forge/types/index.d.ts`, `plugins/forge/hooks/grants/model.ts`,
    `plugins/forge/hooks/grants/spec.ts`, `plugins/forge/hooks/grants/register.tsx` (text
    only), `plugins/forge/hooks/grants/tests/parse.test.ts`,
    `plugins/forge/hooks/grants/tests/grants.test.tsx`; copy: the `push` entries.
    Changes:
    - `GrantAction = 'comment' | 'push' | 'commit' | 'open-pr' | 'create-issue'`
    - `TARGETS_BY_ACTION.commit = ['branch']`
    - `ACTIONS = ['comment', 'push', 'commit', 'open-pr', 'create-issue']`
    - `refusal`'s protected-branch message becomes
      `` `${target.branch} is a protected branch; ${action} grants on it are never given` ``
    - `readSpec`'s default-branch message becomes
      `` `${target.branch} is the default branch; ${action} grants on it are never given` ``
    - `USAGE` reads `Actions: comment, push, commit, open-pr, create-issue.`, and the grant
      tool's description lists `commit`

    Tests:
    - `refusal('commit', { kind: 'branch', repo: REPO, branch: 'feat/x' })` → null
    - `refusal('commit', { kind: 'repo', repo: REPO })` → `/commit grants apply to branch targets/`
    - `refusal('commit', { kind: 'branch', repo: REPO, branch: 'master' })` → `/protected/`
    - `/grants add commit branch` →
      `Granted G1: commit on branch feat/42-tz of github.com/acme/shop, for this session.`
    - `/grants add commit branch master` → `/^Not granted: master is a protected branch/`
    - `/grants add commit repo` → `/^Not granted: commit grants apply to branch targets/`

    Done when: `claude plugin test plugins/forge` passes.
  - [x] **T4.2 — Read `git commit` as an intent** — tier: junior; depends on: T4.1; files:
    `plugins/forge/hooks/grants/intent.ts`, `plugins/forge/hooks/grants/tests/parse.test.ts`;
    copy: `GIT_PUSH` and `readPush`; adds:
    `const GIT_COMMIT: FlagSpec = { values: ['-m', '--message', '-F', '--file'], switches: ['-a', '--all', '-q', '--quiet', '-s', '--signoff'] }`
    and `function readCommit(args: readonly string[], cwd: string | null): RawIntent | null`.
    `readCommit` answers null when parsing fails, there are positional words, or there is no
    message flag. Otherwise it answers
    `intent('commit', { repo: { kind: 'remote', name: null }, cwd, summary: 'git commit' })`.
    `readGit` dispatches on `located.rest[0]` (`push` → `readPush`, `commit` → `readCommit`),
    and keeps the `-C` with no directory check.
    Tests: `git commit -m 'feat: tz offsets'` →
    `{ action: 'commit', subject: null, number: null, repo: { kind: 'remote', name: null }, branch: null, cwd: null, summary: 'git commit' }`;
    `git -C /work/app commit -a -F - <<'EOF'\nfeat: tz\nEOF` → matches
    `{ action: 'commit', cwd: '/work/app' }`; `git commit -q --message=wip` → action
    `commit`. These are null: `git commit`, `git commit --amend -m x`,
    `git commit --no-verify -m x`, `git commit -m x src/a.rs`, `git commit -m x -- src/a.rs`,
    `git commit -am x`, `git commit -m "$(cat msg)"`, `git add . && git commit -m x`.
    Done when: `claude plugin test plugins/forge` passes.
  - [x] **T4.3 — Grant commits, and label an allow a grant covers** — tier: junior; depends
    on: T4.2; files: `plugins/forge/hooks/grants/resolve.ts`,
    `plugins/forge/hooks/grants/register.tsx`,
    `plugins/forge/hooks/grants/tests/grants.test.tsx`. Changes:
    - `resolveIntent`: the branch is looked up for `open-pr` and for `commit`
      (`raw.branch ?? (await checkoutAt($, dir)).branch`).
    - `grantFor`: the protected-branch / null-branch refusal covers `push` and `commit`.
    - The `Bash` `tool.check` hook looks for a grant on any verdict but `deny` (today: only
      `ask`). It still answers
      `{ decision: 'allow', reason: 'forge grant <id>: …' }` and records the use only with a
      `tool_use_id`.

    So a workflow hook above forge sees the grant even when core already allowed the command.
    Tests: `fakeHost` gains a third parameter, `core: 'ask' | 'allow' = 'ask'`, answered by
    its `tool.check`.
    - Core `ask`, after `add commit branch`: `git commit -m 'feat: tz'` → `allow`;
      `git commit --amend -m x` → `ask`; `git commit -m x && git push` → `ask`.
    - Core `allow`, after `add commit branch`:
      `$.tool.check({ tool: 'Bash', input: { command: 'git commit -m wip' } })` →
      `{ decision: 'allow', reason: 'forge grant G1: commit on branch feat/42-tz of github.com/acme/shop, for this session' }`,
      and `git status` → reason `undefined`.

    Done when: `claude plugin test plugins/forge` passes.
  - [x] **T4.4 — Limits classifier** — tier: junior; files: new
    `plugins/workflow/hooks/work/limits.ts`, new
    `plugins/workflow/hooks/work/tests/limits.test.ts`; copy: `commandOf` in
    `plugins/forge/hooks/grants/register.tsx`, the regex style of `FORGE_CHANGING` in
    `register.tsx`. Adds:
    - `import type { ResultOf } from 'claude-code'`
    - `export type Verdict = ResultOf['tool.check']`
    - `export type LimitedAction = 'commit' | 'push' | 'stash' | 'reset' | 'checkout' | 'pull-request'`
    - `export function commandOf(input: unknown): string | null`
    - `export function limitedAction(command: string): LimitedAction | null`, with
      `` const GIT_OPTIONS = String.raw`(?:\s+(?:-[Cc]\s+(?:"[^"]*"|'[^']*'|\S+)|-{1,2}[\w-]+(?:=\S+)?))*` ``,
      `` const GIT_LIMITED = new RegExp(String.raw`\bgit${GIT_OPTIONS}\s+(commit|push|stash|reset|checkout|restore)\b`) ``
      and `const PULL_REQUEST = /\bgh\s+pr\b|\btea\s+(?:pulls?|pr)\b|\bfj\s+pr\b/`. The
      leftmost git match wins, and `restore` answers `checkout`. Otherwise
      `PULL_REQUEST` → `pull-request`, else null.
    - `export function limitVerdict(verdict: Verdict, command: string | null): Verdict`. It
      returns `verdict` itself unless the decision is `allow`, `reason` does not start with
      `forge grant `, and `limitedAction(command)` is not null. Then it returns
      `` { decision: 'ask', reason: `An implementer may not ${DESCRIBED[action]} without your approval, and no forge grant covers this command.` } ``
      with `DESCRIBED`: commit → `commit`, push → `push`, stash → `stash`, reset → `reset`,
      checkout → `check out or restore files`, pull-request → `run a pull request command`.

    Tests, `limitedAction`:
    - `git commit -m wip` → `commit`
    - `git -C /work/app commit -F - <<'EOF'\nfeat: x\nEOF` → `commit`
    - `git -c user.name=x commit -m y` → `commit`
    - `cd /work/app && git commit -m x` → `commit`
    - `git add -A && git commit -m x && git push` → `commit`
    - `git stash && git commit -m x` → `stash`
    - `git push -u origin feat/x` → `push`
    - `git stash list` → `stash`
    - `git reset --hard HEAD~1` → `reset`
    - `git checkout -- src/a.rs` → `checkout`
    - `git restore src/a.rs` → `checkout`
    - `gh pr create --fill` → `pull-request`
    - `gh pr view 12` → `pull-request`
    - `tea pulls create` → `pull-request`
    - `tea pr list` → `pull-request`
    - `fj pr create` → `pull-request`
    - `gh pr create && git push` → `push`
    - `rg 'git push' src` → `push` (a mention counts and only costs one approval)
    - null: `git status`, `git diff HEAD`, `git log --grep=commit`, `git --no-pager log`,
      `git add src/a.rs`, `cat .git/HEAD`, `cargo test`, `gh issue view 4`

    Tests, `limitVerdict`:
    - `({ decision: 'allow' }, 'git commit -m wip')` → ask with the `commit` reason above
    - `({ decision: 'allow' }, 'gh pr create --fill')` → ask, reason
      `An implementer may not run a pull request command without your approval, and no forge grant covers this command.`
    - `({ decision: 'allow', reason: 'forge grant G1: commit on branch feat/x of github.com/acme/shop, for this session' }, 'git commit -m wip')`
      → the same object
    - unchanged: `({ decision: 'ask' }, 'git commit -m wip')`,
      `({ decision: 'deny', reason: 'no' }, 'git push')`, `({ decision: 'allow' }, 'cargo test')`,
      `({ decision: 'allow' }, null)`
    - `commandOf({ command: 'ls' })` → `'ls'`; `commandOf(null)` and
      `commandOf({ command: 3 })` → null

    Done when: `claude plugin test plugins/workflow` passes.
  - [x] **T4.5 — `tool.check` limits hook** — tier: junior; depends on: T4.4, T3.2 (both
    edit `register.tsx`); files: `plugins/workflow/hooks/work/runs.ts`,
    `plugins/workflow/hooks/work/register.tsx`, new
    `plugins/workflow/hooks/work/tests/limits-hook.test.tsx`; copy: the forge `Bash`
    `tool.check` hook and its `.catch(() => ({ decision: 'deny', … }))`; the implementer spawn
    in `tests/local.test.tsx`.
    In `runs.ts`, add
    `export async function isImplementer($: EngineInterface, agentId: string): Promise<boolean>`:
    true when `board.runs.has(agentId)`, else when `(await $.agent.list())` has an entry with
    `id === agentId` and `tierOf(type) !== null`. This covers implementers started before a
    mod reload.
    In `register.tsx`, add a hook:
    `on('tool.check', { tool: 'Bash' }, async ($, e, next) => { const verdict = await next(e); if (e.agentId === undefined || !(await isImplementer($, e.agentId))) return verdict; return limitVerdict(verdict, commandOf(e.input)) }).catch(() => ({ decision: 'ask', reason: 'The implementer limits could not be checked.' }))`.
    Test setup: `fakeHost`, plus `on('tool.check', () => core)` with a mutable `core`, plus
    `on('agent.list', () => ({ value: [] }))`. Spawn `workflow:junior-implementer` (agent
    `a1`), then call `$.tool.check({ tool: 'Bash', input: { command }, agentId })`:
    - core allow, `git commit -m wip`, `a1` → `ask`, reason `/^An implementer may not commit/`
    - core `allow` with the reason
      `forge grant G1: commit on branch feat/42-tz of github.com/acme/shop, for this session` → `allow`
    - core allow, no `agentId` (the lead) → `allow`
    - core allow, `a2` (not an implementer) → `allow`
    - core allow, `a1`, `cargo test` → `allow`
    - core ask, `a1`, `git push` → `ask` with no reason
    - with no spawn, `agent.list` answering
      `[{ id: 'a3', type: 'workflow:implementer', description: 'T2 x', status: 'running' }]`,
      `a3`, `git commit -m wip` → `ask`

    If the test engine drops `agentId` from `$.tool.check`, stop and report.
    Done when: `claude plugin test plugins/workflow` passes.
  - [x] **T4.6 — Skill and README text** — tier: junior; files:
    `plugins/forge/skills/grant/SKILL.md`, `plugins/workflow/skills/orchestrate/SKILL.md`,
    `plugins/workflow/skills/implement/SKILL.md`, `README.md`. Edits:
    - **grant SKILL.md:**
      - Description: "comments, pushes," → "comments, commits, pushes,".
      - Table row after `push`:
        `` | `commit` | `branch [<name>]` | `git commit` on that branch with a message (`-m <msg>`, `--message=<msg>`, `-F <file>`, `-F - <<'EOF'`) and only `-a`, `-q`, `-s`; no paths | ``.
      - The never-grantable sentence ends
        "and pushes or commits to `main`, `master`, `develop`, `release/*` or the default branch. Amending (`--amend`) or skipping hooks (`--no-verify`) is never covered."
      - Add `/grants add commit branch` after `/grants add push branch`.
      - End "Using them" with: "In a `workflow` session the `/work` mod puts every commit, push, stash, reset, checkout or pull request command an implementer subagent runs to the user, unless a grant covers it."
    - **orchestrate SKILL.md, "Hard limits":** add after "and pull requests.":
      "The `/work` mod enforces this for implementers: such a command from an implementer goes to the user unless a forge grant (`forge:grant`) covers it."
    - **implement SKILL.md:** "(nor let an implementer)" →
      "(nor let an implementer: the `/work` mod puts such a command of an implementer to the user unless a forge grant covers it)".
    - **README.md, Grants:** add `/grants add commit branch` after the push example. The
      covered list gains "`git commit` on that branch". The never-grantable list gains
      "amended commits", and "pushes to protected branches" becomes "pushes or commits to
      protected branches".

    Done when:
    `grep -c "grants add commit branch" plugins/forge/skills/grant/SKILL.md README.md` prints
    1 for each file, and
    `grep -l "forge grant" plugins/workflow/skills/orchestrate/SKILL.md plugins/workflow/skills/implement/SKILL.md`
    lists both.

PR 3, #22: the gate ledger in the mod, similar decisions

- [ ] **T5 — `gate` tool writes the ledger** — files: new `gate/` (tool, model,
  markdown), `records.ts`, `inbox/collect.ts`, `skills/review-gate/SKILL.md`,
  `review/references/records.md`; reuse: `readReviewFile`, `fingerprint`,
  `writeRecord`; done when: tests walk open → decide → fixing → verify → close to `pass`
  and to `blocked`, a `deferred` row without a reason is refused, and the written
  `gate.json` reads back through `records.ts`
- [ ] **T6 — Decisions across branches and similar-decision suggestions** — depends on:
  T5; files: `decisions.ts`, new `findings/similar.ts`, `findings/report.ts`,
  `inbox/collect.ts`, `register.tsx`; done when: tests show a decision kept in `$.store`,
  a similar one on another branch offered as "Same as before: …", a different rule ID
  never matched, and the reviewer note listing exact matches only

PR 4, #23: one-step pull request

- [ ] **T7 — `open_pr` and Ready to ship** — depends on: T5; files: new `ship/`,
  `register.tsx`, `inbox/collect.ts`, `skills/implement/SKILL.md`, `README.md`; reuse:
  forge detection in `forge.ts`, `isProtectedBranch` logic, the gate record; done when:
  tests show refusals (protected branch, dirty tree, gate not current, existing PR), the
  ask carrying the exact body with code-line count and deferred rows, push then
  `gh pr create` / `tea pulls create` on allow, and the Ready to ship item appearing only
  for a current passing gate without a PR

PR 5, #24: task waves and the plan check

- [ ] **T8 — `run_tasks`, `task_done` and the plan check** (tier: senior — confirm in a
  live session how a plugin-spawned background agent's report reaches the lead, and
  return the agent IDs so the lead can wait on them either way) — files: new `tasks/`,
  `plan.ts`, `register.tsx`, `skills/implement/SKILL.md`, `skills/plan/SKILL.md`; reuse:
  `parsePlan`, `tierOf`, `runStarted`; done when: tests show the ready wave picked with
  overlapping files held back, one spawn per task with the right agent and brief,
  `task_done` ticking only its line, and the plan check's context for a plan missing its
  Branch line and done-whens
- [ ] **Review** — `workflow:review` passes on each PR of the stack

## Deviations

- T1: `close_question` takes an optional `reason`, written as `Closed: <reason>`
  (default "no longer matters").
- T1: a question whose file write fails, or that is asked before the first refresh found
  its worktree, stays in memory marked "not saved", and each refresh retries the write.
  That retry also moves questions held in the atom before the upgrade into files.
- T1: question numbers come from the session's counter and the files of every known
  worktree. Two sessions asking within one refresh (15 s) can still mint the same `Q<n>`
  in different worktrees; the tab's element keys survive that (#19), drafts may mix.
  Left as is.
- T2: the switch is the `$.store` key `workflow:questions-in-files:<repo>`; only an
  explicit `false` turns it off. The command finds the repository from the session's
  working directory.
- T1: questions files are written in place with `$.fs.write(..., { ifVersion })`, not
  write-then-rename. A rename cannot carry a version, and several sessions append to the
  same file, so not losing another session's change mattered more than a reader never
  seeing a half-written file. The number of a new question is chosen from the text being
  edited, so it is retried with the file's new content after a version miss (up to 5
  tries). A write that rejects is stat-ed and written once more at the current version,
  as the engine docs advise, before the question counts as not saved. This replaces
  "Left as is" above for numbers; items and closes are now keyed by worktree and id.
- Questions storage, decided by the user after T1/T2 shipped in #28 (2026-12-10): answered
  questions must not pile up in the repository; anything worth keeping already lands in the
  plan (`Answered:` under Open questions, Deviations). A worktree's questions now live in
  `.tasks/<branch, / as +>/questions.md`, untracked through `info/exclude` (added before
  the first write; a failure leaves the question "not saved"). The plan-file and
  `docs/plans/questions/` paths and the `/work questions on|off` switch (T2) are gone; the
  fingerprint excludes `.tasks/` instead. A detached HEAD keeps questions in memory. Once
  per checkout and session the mod removes the `questions.md` of every `.tasks/` folder
  whose branch no longer exists; a removed worktree takes its `.tasks/` along. The table
  and fingerprint paragraph under Approach describe the T1/T2 design as first built.

- Plan steps: T3–T4 were split into steps (T3.1–T3.3, T4.1–T4.6) by a planner after the
  plan-steps change (#27). Its findings changed the approach:
  - Forge's `Bash` hook looked for a grant only on an `ask` verdict. With core allowing a
    command and the workflow hook above forge, workflow would ask despite a grant, so forge
    now looks for one on any verdict but `deny` (T4.3).
  - The mod cannot know the directories a change touches at spawn (it has no base), so a
    nested `AGENTS.md` counts when an uncommitted path or the prompt names its directory
    (T3.2).
  - Un-numbered conventions cannot be appended mechanically: `P#` bullets are appended, and
    `rules:reviewer` is told which instruction files to read for the rest (T3.1).
  - `git checkout` cannot be told apart from a branch switch, so every checkout and restore
    is limited, and every `gh pr …` command, read-only ones included (T4.4).
  - The run board lives in memory only, so implementer detection falls back to
    `$.agent.list()` after a reload (T4.5).
  - `rules:security-reviewer` also owns `[review: rules:security-reviewer]` rules in other
    constitutions (`rust-core:constitution`); T3.3 decides how they reach it.
- T5, T7 (user, 2026-12-10): `gate.json` records the git tree of the reviewed files
  (`tree`, from `git write-tree` over a temporary index with the questions files left out),
  and `open_pr` accepts a clean worktree whose `HEAD^{tree}` equals it, so committing what
  was reviewed keeps the gate current.
- T7 (user, 2026-12-10): `open_pr` is allowed without asking only by a session or branch
  `open-pr` grant; a `once` grant still asks.
- T3.3 live check (2026-12-10, headless `claude -p` with only this worktree's rules,
  rust-core and workflow plugins): `skills:` entries take the `plugin:skill` form, also for
  another plugin's skill. `rules:reviewer` quoted GENERAL-13 and the last paragraph of
  `rules:constitution`; `rust-core:reviewer` quoted RUST-5 and RUST-19 (the file's last
  line); `rules:security-reviewer` quoted GENERAL-9, GENERAL-13 and RUST-19. Each quoted
  word for word from context with no tool call, and the debug log shows `Preloaded skill …`
  for each. With rust-core not installed, `rules:security-reviewer` still started, with one
  debug-log warning, and answered RUST-19 "not in context". So `rules:security-reviewer`
  lists `rust-core:constitution` too, and the lead pastes only a rule tagged for a reviewer
  whose `skills:` lacks its constitution.
- T4 review gate: the security review showed the T4.4 denylist could be bypassed (aliases,
  quoted program names, global options with separate values, `switch`, `merge`/`rebase`,
  `gh -R … pr`, `gh api` writes). The limits now fail closed: a small shell reader
  (`shell.ts`) splits the command, each git command must use a read-only verb (listing
  forms only for `branch`, `config`, `remote`, `worktree`), `-c` keys come from a short
  safe list, and anything unreadable that names git, gh, tea or fj asks. `LimitedAction`
  gains `git`, `forge` and `unreadable`. A subagent started by an implementer is limited
  too (the `parentId` chain). It is a guardrail, not a sandbox: a script the implementer
  writes and runs is not inspected.
- T4 review gate, round 2: globs and braces that could name a tool, `git-<verb>` programs,
  `$'…'` quoting, a program after `=` or in a short option's value (`git grep -O…`),
  `GIT_*`/`PAGER`/`EDITOR` assignments before git, and quoted shell code that names a tool
  are limited too. `gh`, `tea` and `fj` verbs are on read-only allow-lists like git's, so an
  alias or any write asks. Accepted risk: a line the reader cannot parse that names no tool
  at all (`eval "$(… | base64 -d)"`) is not limited. Limiting every unreadable line would
  make `awk '{print $1}'`, `jq` filters and `for` loops ask, which costs more than a
  guardrail that is not a sandbox can win back.
- T4 review gate, round 3 (chosen by the user as the last): redirections are read whole,
  so their targets stay out of argv, and more spellings of a tool name ask. What the last
  verification still found (`gh api -iX …` clusters, `GIT_*` named through `declare -n` or
  `printf -v`, backslash-newline in a name, case-insensitive names on macOS) went to #29.
- T4 review gate: forge grants for `commit` and `push` resolve the directory from the
  calling agent's `cwd` (no grant for an unknown agent) and require the same git common dir
  as the session checkout. On a verdict the core already allows, only `session` grants
  match, so a `once` grant is kept for a command that asks.
