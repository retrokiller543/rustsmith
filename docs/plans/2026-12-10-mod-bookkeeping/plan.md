# Let the workflow mod do the bookkeeping from plan to pull request

**Branch:** feat/20/23-open-pr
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

- [x] **T5 — `gate` tool writes the ledger** (GENERAL tests, compatibility: `gate.json` keeps
  `version: 1` and a gate the old skill wrote still reads) — depends on: T4; done when:
  tests walk open → decide → fixing → verify → close to `pass` and to `blocked`, a
  `deferred` row without a reason is refused, and the written `gate.json` reads back
  through `records.ts`
  - [x] **T5.1 — Contract: gate types, row fields, stubs** — tier: junior; files:
    `records.ts`, new `gate/model.ts`, new `gate/open.ts`, new `gate/decide.ts`, new
    `gate/verify.ts`, new `gate/markdown.ts`, new `tests/gate-model.test.ts`; copy:
    `records.ts` `readResult` (reading optional fields), `tests/plan-questions.test.ts`
    (pure test file); adds:
    `records.ts`: `GateRow = { id: string; rule: string | null; file: string | null; line: number | null; finding: string; disposition: string; reason: string; verification: string | null }`,
    `readRow` reads `rule` and `file` (string, else null), `line` (integer, else null),
    `reason` (`text()`).
    `gate/model.ts`:
    `type Disposition = 'needs-decision' | 'fixed' | 'incorporated' | 'deferred' | 'rejected'`,
    `type Verification = 'resolved' | 'partially-resolved' | 'not-addressed'`,
    `const DISPOSITIONS: readonly Disposition[] = ['fixed', 'incorporated', 'deferred', 'rejected', 'needs-decision']`,
    `const VERIFICATIONS: readonly Verification[] = ['resolved', 'partially-resolved', 'not-addressed']`,
    `const GATE_ACTIONS = ['open', 'decide', 'fixing', 'verify', 'close'] as const`,
    `type GateAction = (typeof GATE_ACTIONS)[number]`,
    `type GateFinding = { rule: string | null; file: string | null; line: number | null; status: Exclude<ResultStatus, 'pass'>; text: string }`,
    `type Ledger = Pick<GateRecord, 'kind' | 'issue' | 'state' | 'rows'>`,
    `type Verdict = { row: string; verification: string }`,
    `type GateStep = { ok: true; ledger: Ledger } | { ok: false; reason: string }`,
    `type GateFile = Ledger & { version: 1; branch: string | null; head: string; fingerprint: string; at: string }`,
    and these implemented here:
    `findingText(finding: GateFinding): string` (rule, then `file` or `file:line`, then
    text, empty parts left out, joined by one space);
    `newRow(id: string, finding: GateFinding, kind: Ledger['kind']): GateRow` (status
    `fail` → `fixed` on code, `incorporated` on plan; `manual` and `not-checked` →
    `needs-decision`; `reason: ''`, `verification: null`);
    `closedRefusal(state: GateState): string | null` (`pass`/`blocked` →
    `The gate is <state>; open a new one with action open.`, else null);
    `missingRow(rows: readonly GateRow[], id: string): string` (`No row F9; the rows are F1, F2.`,
    or `No row F9; the ledger is empty.`).
    Stubs that `throw new Error('not implemented')`:
    `open.ts`: `findingsOf(results: readonly ReviewResult[]): GateFinding[]`,
    `openLedger(kind: Ledger['kind'], issue: string | null, findings: readonly GateFinding[]): Ledger`;
    `decide.ts`: `decide(ledger: Ledger, row: string, disposition: string, reason: string): GateStep`,
    `startFixing(ledger: Ledger): GateStep`, `closeLedger(ledger: Ledger): GateStep`;
    `verify.ts`: `verify(ledger: Ledger, findings: readonly GateFinding[], verdicts: readonly Verdict[]): GateStep`;
    `markdown.ts`: `ledgerFileName(kind: Ledger['kind']): string`,
    `renderLedger(gate: GateFile): string`, `ledgerSummary(gate: GateFile, path: string): string`;
    tests: `findingText` `{GENERAL-2, src/tz.rs, 88, "error discarded"}` →
    `GENERAL-2 src/tz.rs:88 error discarded`; `{P5, null, null, "reviewer not installed"}` →
    `P5 reviewer not installed`; `{GENERAL-18, src/tz.rs, null, ""}` → `GENERAL-18 src/tz.rs`;
    `{null, null, null, "T3 has no done-when"}` → `T3 has no done-when`; `newRow('F1', fail
    GENERAL-2 src/tz.rs:88, 'code')` → `{ id: 'F1', rule: 'GENERAL-2', file: 'src/tz.rs', line: 88, finding: 'GENERAL-2 src/tz.rs:88 error discarded', disposition: 'fixed', reason: '', verification: null }`;
    same on `'plan'` → `incorporated`; `manual` and `not-checked` → `needs-decision`;
    `parseGate({ version: 1, state: 'ledger', rows: [{ id: 'F1', finding: 'x', disposition: 'fixed', verification: null }] }).rows[0]`
    → `rule`, `file`, `line` null and `reason: ''` (test name: "a gate the skill wrote
    still reads"); done when: `claude plugin test plugins/workflow` passes and
    `tsc -p <the brief's tsconfig>` is clean (a `noEmit` config outside the repository; `tsc -p plugins/workflow` would write .js files into it)
  - [x] **T5.2 — `findingsOf` and `openLedger`** — tier: junior; depends on: T5.1; files:
    `gate/open.ts`, new `tests/gate-open.test.ts`; copy: `findings/model.ts` `workOrder`
    (filtering results by status); rules: `findingsOf` keeps every result whose status
    is not `pass`, in order, as `{ rule: id, file, line, status, text }`; `openLedger`
    numbers rows `F1…` in order through `newRow`, state `ledger`; tests: results
    `[GENERAL-2 fail src/tz.rs:88 "error discarded", GENERAL-13 pass, GENERAL-18 manual src/tz.rs "retry untested", P5 not-checked "reviewer not installed"]`
    → `findingsOf` gives 3; `openLedger('code', '#42', those)` → rows F1 `fixed`
    `GENERAL-2 src/tz.rs:88 error discarded`, F2 `needs-decision`
    `GENERAL-18 src/tz.rs retry untested`, F3 `needs-decision` `P5 reviewer not installed`,
    state `ledger`, issue `#42`; `openLedger('plan', null, [fail, rule null, "T3 has no done-when"])`
    → F1 `incorporated`; `openLedger('code', null, [])` → rows `[]`, state `ledger`;
    done when: `claude plugin test plugins/workflow` passes
  - [x] **T5.3 — `decide`, `startFixing`, `closeLedger`** — tier: junior; depends on: T5.1;
    files: `gate/decide.ts`, new `tests/gate-decide.test.ts`; copy:
    `findings/model.ts` `mergeReview` (returns new objects, never mutates); rules, checked
    in this order:
    `decide`: `closedRefusal(state)`; unknown row → `missingRow`; disposition not in
    `DISPOSITIONS` → `Unknown disposition "<d>"; use one of fixed, incorporated, deferred, rejected, needs-decision.`;
    `incorporated` on a code gate → `incorporated is for plan gates; use fixed.`;
    `deferred`/`rejected` with a blank reason → `<d> needs a reason: why the remaining risk is acceptable here.`;
    else that row gets the disposition and `reason.trim()`, state unchanged.
    `startFixing`: `closedRefusal`; any `needs-decision` row →
    `Still waiting on a decision: F2, F3. Record each with action decide first.`; else
    state `fixing`.
    `closeLedger`: `closedRefusal`; `pass` when state is `verifying` and every row is
    settled (`deferred`/`rejected`; or `fixed`/`incorporated` with verification
    `resolved`), else `blocked`;
    tests: ledger F1 `fixed`, F2 `needs-decision` (state `ledger`):
    `decide(F2, 'deferred', 'tracked in #50')` → F2 deferred with that reason, state
    `ledger`; `decide(F2, 'deferred', '  ')` → refused `deferred needs a reason…`;
    `decide(F2, 'rejected', '')` → refused; `decide(F9, 'fixed', '')` → `No row F9; the rows are F1, F2.`;
    `decide(F1, 'skip', '')` → unknown-disposition refusal; `decide(F1, 'incorporated', '')`
    on code → refused; on a `pass` gate → `The gate is pass; open a new one with action open.`;
    `startFixing` with F2 `needs-decision` → `Still waiting on a decision: F2. …`; after F2
    deferred → state `fixing`; `closeLedger` in `verifying` with F1 `fixed`/`resolved`, F2
    `deferred`/null → `pass`; F1 `not-addressed` → `blocked`; state `fixing` with all
    resolved → `blocked`; empty rows in `verifying` → `pass`; on `blocked` → refused;
    done when: `claude plugin test plugins/workflow` passes
  - [x] **T5.4 — `verify`** — tier: junior; depends on: T5.1; files: `gate/verify.ts`, new
    `tests/gate-verify.test.ts`; copy: `findings/model.ts` `mergeReview`;
    rules, in order: `closedRefusal`; state not `fixing`/`verifying` →
    `Call fixing before verify.`; each verdict: unknown row → `missingRow`; a row with a
    rule → `F1 is checked against the review; give verdicts only for rows without a rule.`;
    verification not in `VERIFICATIONS` →
    `Unknown verification "<v>"; use resolved, partially-resolved or not-addressed.`.
    Then each existing row: `deferred`/`rejected` → verification unchanged; rule set →
    `not-addressed` if any finding has the same `rule` and `file` (line ignored), else
    `resolved`; no rule → its verdict if given, else unchanged. Each finding with a rule
    and no existing row of the same `rule` and `file`, and each finding without a rule,
    becomes `newRow('F<n>', finding, kind)`, n continuing past the highest existing
    `F<n>`. State `verifying`;
    tests: code ledger in `fixing`, F1 `fixed` GENERAL-2 src/tz.rs:88, F2 `deferred`
    GENERAL-18 src/tz.rs: findings `[GENERAL-18 manual src/tz.rs]` → F1 `resolved`, F2
    verification null, 2 rows, state `verifying`; `[GENERAL-2 fail src/tz.rs:90]` → F1
    `not-addressed`; `[GENERAL-7 fail src/io.rs:3 "leak"]` → F1 `resolved`, new F3 `fixed`
    `GENERAL-7 src/io.rs:3 leak`; same ledger in `ledger` → `Call fixing before verify.`;
    in `verifying`, a second call with `[]` turns an earlier `not-addressed` into
    `resolved`; plan ledger F1 `incorporated` (no rule) with verdict
    `{F1, partially-resolved}` → F1 `partially-resolved`; verdict for code F1 → refused;
    verdict `{F9, resolved}` → `No row F9; …`; verdict `{F1, done}` on the plan ledger →
    unknown-verification refusal; done when: `claude plugin test plugins/workflow` passes
  - [x] **T5.5 — `review-findings.md` rendering** — tier: junior; depends on: T5.1; files:
    `gate/markdown.ts`, new `tests/gate-markdown.test.ts`; copy:
    `findings/model.ts` `workOrder` (sections joined); rules: `ledgerFileName` code →
    `review-findings.md`, plan → `plan-review-findings.md`. `renderLedger`: heading
    `# Review gate: <branch, or "detached HEAD">`, blank line, `State: **<state>** · <kind> · issue <issue> · head <first 7 of head> · <at>`
    (issue part left out when null), blank line, table
    `| ID | Finding | Disposition | Reason | Verification |` / `|---|---|---|---|---|`, one
    row per gate row as `| ${cells.join(' | ')} |` (cells with whitespace runs made one
    space and `|` escaped as `\|`; null verification `—`), blank line, counts line, final
    newline. Counts: for each of fixed, incorporated, deferred, rejected, needs-decision
    with a non-zero count, `<name> <n>` (`needs decision` with a space), joined ` · `.
    No rows: the table and counts are replaced by `No findings.`. `ledgerSummary`:
    `Gate <state>: <counts>. Ledger: <path>`, then `- <id> <verification ?? disposition> <finding>`
    per row (unescaped), then, when n rows are `needs-decision`,
    `<n> row(s) wait(s) on the person in Needs you (F2, F3); record each answer with action decide.`;
    tests: gate `{ kind: 'code', branch: 'feat/42-tz', head: 'abc1234def', at: '2026-12-10T16:55:00.000Z', issue: '#42', state: 'fixing' }`
    with F1 `GENERAL-2 src/tz.rs:88 a | b` fixed/resolved and F2
    `GENERAL-18 src/tz.rs retry untested` deferred "tracked in #50" → exactly
    `# Review gate: feat/42-tz\n\nState: **fixing** · code · issue #42 · head abc1234 · 2026-12-10T16:55:00.000Z\n\n| ID | Finding | Disposition | Reason | Verification |\n|---|---|---|---|---|\n| F1 | GENERAL-2 src/tz.rs:88 a \| b | fixed |  | resolved |\n| F2 | GENERAL-18 src/tz.rs retry untested | deferred | tracked in #50 | — |\n\nfixed 1 · deferred 1\n`;
    branch null and issue null → `# Review gate: detached HEAD` and no issue part; no
    rows → ends `No findings.\n`; `ledgerSummary(gate, '/t/review-findings.md')` first
    line `Gate fixing: fixed 1 · deferred 1. Ledger: /t/review-findings.md`; with F2
    `needs-decision` the last line is
    `1 row waits on the person in Needs you (F2); record each answer with action decide.`;
    done when: `claude plugin test plugins/workflow` passes
  - [x] **T5.6 — `gate` tool, its hook and registration** — tier: standard (I/O across
    records, fingerprint and the fake host); depends on: T5.2, T5.3, T5.4, T5.5; files: new
    `gate/tool.ts`, new `gate/register.ts`, `findings/report.ts` (only `export` on
    `rootOf` and `branchOf`), `register.tsx`, new `tests/gate.test.tsx`; copy:
    `findings/report.ts` `land`/`recordReport` (worktree, head, fingerprint, queue),
    `inbox/register.tsx` `registerInboxTools` and the `REPORT_NAME` `tool.run` hook,
    `tests/findings.test.tsx` `host()`; adds:
    `GATE_TOOL = 'gate'`, `GATE_NAME = 'mcp__workflow__gate'`, `GATE_SCHEMA` (`action`
    enum `GATE_ACTIONS` required; `worktree`; `kind` `code|plan`, open only; `issue`,
    open only; `findings` `[{ id?, status: fail|manual|not-checked, text }]`, plan gates
    only, on open and with only the new findings on verify; `row`, `disposition` enum
    `DISPOSITIONS`, `reason` for decide; `verdicts` `[{ row, verification }]` for verify
    of rows without a rule),
    `type GateReply = { ok: true; text: string } | { ok: false; reason: string }`,
    `runGate($: EngineInterface, input: Record<string, unknown>): Promise<GateReply>`,
    `registerGateTool($: EngineInterface): Promise<void>`, `registerGateHooks(on: On): void`.
    `runGate`: unknown action → `action must be one of open, decide, fixing, verify, close.`;
    worktree from `input.worktree` or the session's cwd through `rootOf` (null →
    `<path> is not inside a git worktree; pass worktree.`); then inside a module
    `queue()`: branch, `git rev-parse HEAD`, `fingerprint`, `parseGate(gate.json)`,
    `readReviewFile(review.json)`; a code `open` or `verify` without a review whose
    head and fingerprint match →
    `There is no current review of <worktree>: review.json is missing or older than the worktree. Run workflow:review, then call gate again.`;
    any action but `open` without a gate →
    `No gate is open in <worktree>; call gate with action open first.`; dispatch to the
    T5.2–T5.4 functions (code findings from `findingsOf(review.results)`, plan findings
    from `input.findings`); on `ok`, write `gate.json` with `writeRecord` as
    `{ version: 1, kind, branch, head, fingerprint, at, issue, state, rows }` (`at` from
    `$.clock.now()` as ISO), then `writeWhole` the `ledgerFileName(kind)` file beside it
    with `renderLedger`, and answer `ledgerSummary`. Hook: `noticeInbox` before, then
    `runGate`, then `refreshLocal` and `noticeInbox`; `ok` → `{ result: text }`, refused →
    `{ deny: reason }`; `.catch` → `{ deny: 'gate failed: <message>' }`. `register.tsx`:
    `await registerGateTool($).catch(ignore)` in `session.start` after
    `registerInboxTools`, `registerGateHooks(on)` after `registerInboxHooks(on)`;
    tests (review.json seeded with head `abc` and fingerprint `await sha256('diff')`):
    "the gate walks from open to pass" (open → F1 fixed GENERAL-2, F2 needs-decision
    GENERAL-18, `review-findings.md` contains `| F2 |`; decide F2 deferred "tracked in #50";
    fixing; review.json replaced by GENERAL-2 pass, GENERAL-18 manual; verify; close →
    result starts `Gate pass`, and `parseGate` of `gate.json` gives state `pass`, F1
    `resolved`, F2 reason `tracked in #50`, head `abc`); "a fix that did not land blocks
    the gate" (re-review still GENERAL-2 fail → F1 `not-addressed`, close → `Gate blocked`);
    "a deferred row without a reason is refused" (deny text matches
    `/deferred needs a reason/`, `gate.json` F2 still `needs-decision`); "a gate is not
    opened on a stale review" (review head `old` → deny matches `/no current review/`, no
    `gate.json`); "a gate the skill wrote can still be closed" (legacy `gate.json` without
    rule fields, close → `blocked`); done when: `claude plugin test plugins/workflow`
    passes and `tsc -p <the brief's tsconfig>` is clean (a `noEmit` config outside the repository; `tsc -p plugins/workflow` would write .js files into it)
  - [x] **T5.7 — Skill text and record format** — tier: standard (prose); depends on:
    T5.1; files: `skills/review-gate/SKILL.md`, `skills/review/references/records.md`,
    `inbox/yolo.ts`, `tests/inbox.test.tsx`; rewrite: Steps become
    which `gate` action to call when (open after the review, decide for each row not
    fixed and for each answer from Needs you, fixing, verify after the same review on the
    same scope, close once more after at most one extra fix-and-verify round); drop the
    hand-written JSON, `info/exclude` and file-regeneration instructions; keep "What the
    caller supplies", "How findings are judged" and "Return". In `records.md`, the
    writer of `gate.json` and `review-findings.md` is the `/work` mod from `gate` calls;
    rows gain `rule`, `file`, `line` (absent in gates older skills wrote); `fail` rows
    start `fixed` (`incorporated` on plans), others `needs-decision`; `deferred` and
    `rejected` rows keep `verification: null`. `inbox/yolo.ts` `YOLO_RULES[1]` becomes
    ``'For a plan question, mark its bullet `Answered: <your choice>`; for a gate row, record your call with the `gate` tool, action `decide`.'``
    and the YOLO test's expected text changes to match; done when:
    `claude plugin test plugins/workflow` passes and `grep -n 'gate.json' skills/review-gate/SKILL.md`
    shows no instruction to write it by hand
  - [x] **T5.8 — One question per finding on Needs you** — tier: junior; depends on: T5.1;
    files: `inbox/collect.ts`, new `tests/gate-inbox.test.tsx`; copy: `tests/inbox.test.tsx`
    (host, open the inbox, read the titles); rule: `manualItems` leaves out a manual review
    result when the worktree's `gate` has a row whose `rule` equals the result's `id` and
    whose `file` equals the result's `file`: the gate row is the one the person answers.
    A gate without `rule` fields (written by the old skill) hides nothing; tests: review
    with manual GENERAL-18 `src/tz.rs` and a gate row F2 `rule: 'GENERAL-18'`,
    `file: 'src/tz.rs'`, `needs-decision` → the tab lists `F2 …` and no
    `GENERAL-18 src/tz.rs …` item; the same gate row without `rule`/`file` → both are
    listed; a gate row for GENERAL-18 `src/io.rs` → both are listed; done when:
    `claude plugin test plugins/workflow` passes
- [x] **T6 — Decisions across branches and similar-decision suggestions** (GENERAL tests,
  compatibility: `decisions.json` keeps `version: 1`; `[manual]` rules are never settled by
  a match, it is only a shorthand the person presses) — done when: tests
  show a decision kept in `$.store`, a similar one on another branch offered as "Same as
  before: …", a different rule ID never matched, and the reviewer note listing exact
  matches only
  - [x] **T6.1 — Similarity as a pure function** — tier: junior; files: new
    `findings/similar.ts`, new `tests/similar.test.ts`; copy: `tests/plan-questions.test.ts`;
    adds: `const SIMILAR_AT_LEAST = 0.5`, `const SAME_AS_BEFORE = 'Same as before: '`,
    `words(text: string): Set<string>` (`text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []`,
    keep tokens of 3 or more characters),
    `jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number` (|a∩b| / |a∪b|, 0
    when the union is empty),
    `similarDecision<T extends Pick<Decision, 'kind' | 'id' | 'question'>>(rule: string, question: string, past: readonly T[]): T | null`
    (only `kind === 'review'` with `id === rule`; score `jaccard(words(question), words(past.question))`;
    keep score ≥ `SIMILAR_AT_LEAST`; highest score wins, a tie goes to the later entry),
    `sameAsBefore(answer: string): string` (strips any leading `SAME_AS_BEFORE`, then
    prefixes it once); tests: `words('Error from flush() discarded — propagate it with context')`
    → `error, from, flush, discarded, propagate, with, context`; `words('Ünïcode café OK')`
    → `ünïcode, café`; `words('')` → none; `jaccard({a,b},{b,c})` → 1/3; empty and empty
    → 0; equal sets → 1; `similarDecision('GENERAL-18', 'new retry path has no test — decide whether it needs one', [review GENERAL-18 'retry path has no test — decide whether it needs one'])`
    → that decision (8/9); same text under GENERAL-17 → null; same text with
    `kind: 'gate'` and `id: 'GENERAL-18'` → null; `'upload loop has no test'` against
    `'new retry path has no test'` → null (2/7); `'alpha beta'` against
    `'alpha beta gamma delta'` → match (exactly 0.5); two equal-scoring decisions
    answered `ignore` then `fix it` → the `fix it` one; `'alpha beta gamma delta eta'`
    against an exact copy (1.0) listed before `'alpha beta gamma delta zeta theta'` (4/7)
    → the exact copy; `sameAsBefore('ignore')` → `Same as before: ignore`;
    `sameAsBefore('Same as before: ignore')` → `Same as before: ignore`; done when:
    `claude plugin test plugins/workflow` passes
  - [x] **T6.2 — Decisions kept in `$.store` per repository** — tier: junior; files:
    `decisions.ts`, `inbox/yolo.ts`, new `tests/remembered.test.ts`; copy:
    the `$.store` API in the engine types (`get`/`set` of one key),
    `decisions.ts` `parseDecisions`/`recordDecisions`, `queue.ts` `queue`; adds:
    `export const YOLO_ANSWER = 'left to the agent (yolo)'` moved here (`yolo.ts`
    imports it and re-exports it with `export { YOLO_ANSWER }`),
    `type RememberedDecision = Decision & { branch: string | null }`,
    `const REMEMBERED_LIMIT = 500`,
    `rememberedKey(repo: string): string` → `workflow:decisions:<repo>`,
    `parseRemembered(raw: unknown): RememberedDecision[]` (`{ version: 1, decisions }`,
    each through `readDecision`, `branch` a string else null; anything else → `[]`),
    `mergeRemembered(old: readonly RememberedDecision[], added: readonly RememberedDecision[]): RememberedDecision[]`
    (drop `added` whose answer is `YOLO_ANSWER`; drop `old` entries with the same `key`
    and `branch` as a kept added one; append; keep the last `REMEMBERED_LIMIT`),
    `loadRemembered($: EngineInterface, repo: string): Promise<void>` (reads the key into a
    module cache), `rememberedIn(repo: string): readonly RememberedDecision[]` (cache, or
    `[]`), `rememberDecisions($: EngineInterface, repo: string, branch: string | null, added: readonly Decision[]): Promise<void>`
    (in a module `queue()`: get, `mergeRemembered`, `set` `{ version: 1, decisions }`,
    update the cache). `recordDecisions` then calls
    `rememberDecisions($, checkoutAt(worktree)?.repo ?? worktree, branch, added)` after
    `writeRecord`, with `.catch(() => undefined)` and a comment saying `decisions.json`
    already holds them; tests: `parseRemembered` of two valid entries, one with
    `branch: 'feat/7-sync'` and one without, plus `{ key: 1 }` → 2 entries, branches
    `feat/7-sync` and null; `version: 2` → `[]`; `undefined` → `[]`; `mergeRemembered`
    same key and branch → the newer answer only, at the end; same key on another branch →
    both kept; an added `YOLO_ANSWER` → not added; 500 old + 1 added → 500, the first old
    one gone; done when: `claude plugin test plugins/workflow` passes
  - [x] **T6.3 — Suggestions on Needs you, store loaded on refresh** — tier: standard
    (integration through the fake host); depends on: T6.1, T6.2, T5.8 (shares `inbox/collect.ts`); files: `inbox/collect.ts`,
    `local.ts`, `tests/fixtures.ts`, `skills/review/references/records.md`, new
    `tests/similar-decisions.test.tsx`; copy: `tests/inbox.test.tsx` `host()` and its
    `pick`/send flow, `tests/findings.test.tsx` `spawnReviewer`; changes:
    `manualItems` looks up `similarDecision(result.id, result.text, rememberedIn(checkout.repo))`;
    when found, `shorthands` is `[sameAsBefore(answer), 'fix it', 'ignore']` and `detail`
    gains `` · same rule on <branch, or "detached HEAD">: "<question>"``; nothing is
    recorded until the person sends. `refreshLocal`, after `board.checkouts` is set:
    `await Promise.all(<distinct checkout.repo>.map(repo => loadRemembered($, repo).catch(() => undefined)))`.
    `fixtures.ts`: `Host.store?: Record<string, unknown>` seeds the store map, and
    `Trace.store: Map<string, unknown>` exposes it. `records.md` `decisions.json`
    section: the mod also keeps each answer in its own store, keyed by the repository's
    main worktree, so other branches are offered it as "Same as before"; YOLO answers are
    not kept there; tests (store seeded with
    `workflow:decisions:/work/app` → GENERAL-18 `src/sync.rs` on `feat/7-sync`, question
    `retry path has no test — decide whether it needs one`, answer `ignore`; TREE's
    review has manual GENERAL-18 `src/tz.rs`
    `new retry path has no test — decide whether it needs one`): "a similar answer from
    another branch is offered, not applied" (before pressing, no `decisions.json` and the
    item is on the tab; `pick` index 0 then send → prompt line ends
    `: Same as before: ignore`); "a decision is kept in the store for every branch" (no
    seed; `pick` index 1, send → `trace.store` key holds
    `{ key: 'review:GENERAL-18:src/tz.rs', branch: 'feat/42-tz', answer: 'ignore' }`);
    "a different rule is never matched" (seed under GENERAL-17 → index 0 sends `fix it`);
    "the reviewer is told only the worktree's own decisions" (seeded store, no
    `decisions.json` → spawned prompt lacks `Already decided`; with `decisions.json`
    GENERAL-18 `src/tz.rs` → it lists `src/tz.rs` and not `src/sync.rs`); done when:
    `claude plugin test plugins/workflow` passes and `tsc -p <the brief's tsconfig>` is clean (a `noEmit` config outside the repository; `tsc -p plugins/workflow` would write .js files into it)

PR 4, #23: one-step pull request

- [ ] **T7 — `open_pr` and Ready to ship** (GENERAL tests, errors, compatibility: `gate.json`
  keeps `version: 1` and a gate without `tree` still reads; security: agent, record and forge
  text never leaves its line and never reaches a shell; forge: nothing reaches a forge without
  the person's approval or a session grant) — depends on: T5; files (under
  `plugins/workflow/hooks/work/` unless named from `plugins/` or the root): new `ship/`, new
  `gate/tree.ts`, `gate/tool.ts`, `gate/model.ts`, `records.ts`, `record-files.ts`,
  `register.tsx`, `inbox/collect.ts`, `inbox/yolo.ts`, `view/inbox.tsx`, `tests/fixtures.ts`,
  `plugins/workflow/skills/implement/SKILL.md`, `plugins/workflow/skills/review-gate/SKILL.md`,
  `plugins/workflow/skills/review/references/records.md`, `plugins/forge/skills/grant/SKILL.md`,
  `plugins/forge/hooks/grants/tests/parse.test.ts`, `README.md`; done when:
  `claude plugin test plugins/workflow`, `claude plugin test plugins/forge`,
  `tsc -p <the brief's tsconfig>` and `claude plugin validate plugins/workflow` pass, with tests
  showing: `open` and `verify` stamping `tree`; a clean worktree whose `HEAD^{tree}` equals it
  keeping the gate current; refusals (protected branch, dirty tree, no gate the gate tool
  wrote, gate not pass or not current, existing PR, implementer); the ask carrying the exact
  title and body with the code-line count and deferred rows; only a session `open-pr` grant
  allowing without an ask; push then `gh pr create` / `tea pulls create` in argv form with the
  body on stdin or in one argument; nothing opened when the state changed after approval; and
  the Ready to ship item only for a current passing gate without an open PR, never picked by
  YOLO
  - [x] **T7.1 — Contract: ship types, `safeLine`, stubs** — tier: junior; files: new
    `ship/model.ts`, new `ship/input.ts`, new `ship/lines.ts`, new `ship/refusals.ts`, new
    `ship/body.ts`, new `ship/command.ts`, new `tests/ship-model.test.ts`; copy: the type
    style of `records.ts`, `findingText` in `gate/model.ts` (a helper the contract implements),
    `tests/gate-model.test.ts` for the test file; adds `ship/model.ts` exactly:

    ```ts
    import type { BranchPullRequest } from '../cli'
    import type { ReviewFile, ToolRun } from '../findings/model'
    import type { Reachable } from '../forge'
    import { oneLine } from '../one-line'
    import type { Origin } from '../origin'
    import type { Freshness, GateRecord, GateRow, GateState, ReviewResult } from '../records'

    /** One acceptance criterion of the pull request: met or not, and how. */
    export type Criterion = { text: string; isMet: boolean; how: string }

    /** What the lead passes to `open_pr`, read, checked and made one line per field. */
    export type ShipInput = {
      worktree: string
      title: string
      why: string
      changes: string[]
      criteria: Criterion[]
      notes: string[]
      issues: { closes: string[]; refs: string[] }
      base: string
      isDraft: boolean
    }

    /** Changed code lines against the base, without Markdown, docs, tests, snapshots and lockfiles. */
    export type CodeLines = { added: number; deleted: number; files: number }

    /** Everything `open_pr` reads about a worktree before deciding. */
    export type ShipFacts = {
      input: ShipInput
      worktree: string
      branch: string
      head: string
      defaultBranch: string | null
      /** Paths `git status --porcelain` lists, `.tasks/` left out. */
      dirty: string[]
      /** The gate whose `gate.json` digest matches the mod's store, with its freshness; null for none and for any other `gate.json`. */
      gate: (GateRecord & { freshness: Freshness }) | null
      review: ReviewFile | null
      origin: Origin | null
      forge: Reachable | null
      pulls: BranchPullRequest[] | { error: string }
      /** `git diff --numstat -M origin/<base>...HEAD`; null when it failed. */
      numstat: string | null
      /** Commits on HEAD that origin/<base> lacks; null when unknown. */
      ahead: number | null
      /** Whether an implementer subagent made the call. */
      byImplementer: boolean
    }

    /** Why `open_pr` will not open the pull request. */
    export type Refusal =
      | { kind: 'not-a-worktree'; path: string }
      | { kind: 'elsewhere'; reason: string }
      | { kind: 'detached' }
      | { kind: 'implementer' }
      | { kind: 'protected-branch'; branch: string }
      | { kind: 'dirty-tree'; files: string[] }
      | { kind: 'no-gate' }
      | { kind: 'gate-not-passed'; state: GateState }
      | { kind: 'gate-not-current'; freshness: Exclude<Freshness, 'current'> }
      | { kind: 'no-forge'; host: string | null }
      | { kind: 'forge-unreadable'; message: string }
      | { kind: 'pr-exists'; number: number; url: string }
      | { kind: 'unknown-base'; base: string }
      | { kind: 'no-commits'; branch: string; base: string }

    /** What the pull request body is built from. */
    export type BodyFacts = {
      input: ShipInput
      tools: ToolRun[]
      results: ReviewResult[]
      isReviewCurrent: boolean
      rows: GateRow[]
      lines: CodeLines
      isIntoDefault: boolean
    }

    /** The pull request to open, exactly as the person sees it in the ask. */
    export type PullRequestDraft = { base: string; branch: string; title: string; body: string; isDraft: boolean }

    /** A forge CLI call: its argv, never a shell line, and what it reads on stdin. */
    export type PrCommand = { argv: string[]; stdin: string | null }

    const HIDDEN = /[\u0000-\u0008\u000e-\u001f\u007f-\u0084\u0086-\u009f​-‏‪-‮⁠-⁤⁦-⁩﻿]/gu

    /**
     * Text an agent, a record or a forge supplied, made safe for one line of the pull request body,
     * the ask or a reply: control, zero-width and bidi characters dropped, every whitespace run and
     * line break made one space, and an HTML comment opener, which would hide the rest of the
     * rendered body, written as text.
     */
    export function safeLine(text: string): string {
      return oneLine(text.replace(HIDDEN, '')).replaceAll('<!--', '&lt;!--')
    }
    ```

    Stubs, each body `throw new Error('not implemented')`:
    - `ship/input.ts`: `export const OPEN_PR_SCHEMA: Record<string, unknown> = { type: 'object', properties: {} }`,
      `export function readShipInput(raw: unknown): ShipInput | string`
    - `ship/lines.ts`: `export function newPath(field: string): string`,
      `export function isCounted(path: string): boolean`,
      `export function countCodeLines(numstat: string): CodeLines`
    - `ship/refusals.ts`: `export function isProtected(branch: string, defaultBranch: string | null): boolean`,
      `export function openPullFor(pulls: readonly BranchPullRequest[], branch: string): PullRequest | null`,
      `export function refusals(facts: ShipFacts): Refusal[]`,
      `export function refusalText(refusal: Refusal): string`
    - `ship/body.ts`: `export function buildBody(facts: BodyFacts): string`,
      `export function askText(forge: Reachable['kind'], pr: PullRequestDraft): string`
    - `ship/command.ts`: `export function pushArgv(branch: string): string[]`,
      `export function createCommand(forge: Reachable, origin: Origin, pr: PullRequestDraft): PrCommand`,
      `export function cliName(forge: Reachable['kind']): 'gh' | 'tea'`,
      `export function grantQuery(forge: Reachable['kind'], worktree: string, base: string, branch: string): string | null`,
      `export function sessionGrant(reason: string | undefined, branch: string): string | null`,
      `export function prUrl(stdout: string): string | null`

    Tests, "agent text is kept to one safe line": `safeLine('line one\nline two')` →
    `line one line two`; `safeLine('a\u0085b')` → `a b`; `safeLine('x‮y​z')` →
    `xyz`; `safeLine('\u001b[31mred')` → `[31mred`; `safeLine('fix <!-- hidden')` →
    `fix &lt;!-- hidden`; `safeLine('  ok  ')` → `ok`.
    Done when: `claude plugin test plugins/workflow` passes and `tsc -p <the brief's tsconfig>`
    is clean
  - [x] **T7.2 — Stamp the reviewed tree; a committed gate stays current** — tier: standard
    (git plumbing with a temporary index, and freshness read by every consumer); files: new
    `gate/tree.ts`, `gate/tool.ts`, `gate/model.ts`, `records.ts`, `record-files.ts`,
    `tests/fixtures.ts`, `tests/gate-markdown.test.ts` and any other test file tsc names for a
    missing `tree`, new `tests/gate-tree.test.tsx`,
    `plugins/workflow/skills/review/references/records.md`; copy: `fingerprint` in
    `records.ts` (git through `capture`, `.tasks/` excluded), `host` and `review` in
    `tests/gate.test.tsx`. Changes:
    - `record-files.ts`: `capture($, argv, cwd, env?: Record<string, string>)` passes `env` to
      `$.process.run` when given.
    - `records.ts`: `FINGERPRINT_PATHS` becomes `export const`. `GateRecord` gains
      `tree: string | null` ("the git tree of the files the gate reviewed; null when git could
      not write it, or on a gate written before trees were stamped"), read in `parseGate` as a
      non-empty string, else null. New
      `export function gateFreshness(gate: Pick<GateRecord, 'head' | 'fingerprint' | 'tree'>, head: string | null, print: string | null, headTree: string | null, cleanPrint: string): Freshness`:
      `freshnessOf(gate, head, print)` when `gate.tree` is null, `head` is null or
      `gate.head === head`; else `unknown` when `print` or `headTree` is null; else `current`
      when `print === cleanPrint && headTree === gate.tree`, else `stale`. In `readRecords`,
      when the gate has a `tree` and `gate.head !== head`, the fingerprint is computed too and
      `headTree` is `git rev-parse HEAD^{tree}` through `capture` (trimmed, null on failure);
      the gate's freshness is
      `gateFreshness(gate, head, print, headTree, await sha256Hex(''))` (the fingerprint of a
      clean worktree: empty diff, no untracked file). The review's freshness is unchanged.
    - `gate/model.ts`: `GateFile` gains `tree: string | null`.
    - New `gate/tree.ts`: `export const TREE_INDEX = 'workflow-gate.index'` and
      `export async function reviewedTree($: EngineInterface, worktree: string): Promise<string | null>`:
      1. `index` = `git rev-parse --path-format=absolute --git-path workflow-gate.index`
         (trimmed; null → answer null). It lies beside the worktree's own index, as
         `--index-output` needs.
      2. `git read-tree -m --index-output=<index> HEAD`: HEAD's tree, keeping the stat data of
         the real index so unchanged files are not hashed again; the real index is not
         changed.
      3. With `env: { GIT_INDEX_FILE: index }`: `git add -A -- . :(exclude).tasks/` (the
         `FINGERPRINT_PATHS` words), then `git write-tree`, whose trimmed output is the answer.
      4. Any step that fails answers null. The index file is removed in a `finally` with
         `$.fs.remove(index).catch(() => undefined)`.
    - `gate/tool.ts` `run`: after a step that is `ok`, `tree` is
      `isReviewed ? await reviewedTree($, worktree) : gate.tree`, and `written` carries it next
      to `head` and `fingerprint`, so it shares the digest the mod keeps for `gate.json`.
    - `tests/fixtures.ts`: `Trace` gains `envs: Map<string, Record<string, string>>`; the
      `process.run` handler records `e.init.env` under the command line when it is given.
    - `records.md`: `"tree": "9c1e…"` in the `gate.json` example after `fingerprint`, the
      recipe as a `bash` block beside the fingerprint's, and a bullet: `tree` is the git tree
      of the reviewed files, the worktree as `git add -A` would stage it without `.tasks/`,
      written with `head` and `fingerprint` by `open` and `verify`; null when git could not
      write it and on older gates. A gate also counts as current while the worktree is clean
      and `HEAD^{tree}` equals `tree`, so committing exactly what was reviewed keeps it
      current.

    Tests in `tests/gate-tree.test.tsx`, with the commands of `tests/gate.test.tsx` plus
    `'git rev-parse --path-format=absolute --git-path workflow-gate.index'` →
    `${ROOT}/.git/worktrees/feat+42-tz/workflow-gate.index`, `'git read-tree'` → ``,
    `'git add -A'` → ``, `'git write-tree'` → `t1`:
    - "open and verify stamp the reviewed tree": open → `gate.json` `tree` is `t1`; the calls
      hold `git read-tree -m --index-output=<that path> HEAD` and
      `git add -A -- . :(exclude).tasks/`; `trace.envs` of that add and of `git write-tree`
      is `{ GIT_INDEX_FILE: <that path> }`. With `git write-tree` answering `t9`, `decide` keeps
      `t1` and `verify` writes `t9`.
    - "a tree git cannot write is left out": `git write-tree` exit 1 → the gate opens, with
      `tree` null.
    - "a gate written before trees still reads": `parseGate` of a gate without `tree` → null.
    - "a committed reviewed tree keeps the gate current", `gateFreshness` with
      `clean = await sha256('')`, gate `{ head: 'old', fingerprint: 'f', tree: 't1' }`:
      `('abc', clean, 't1', clean)` → `current`; `('abc', clean, 't2', clean)` → `stale`;
      `('abc', 'dirty', 't1', clean)` → `stale`; `('abc', clean, null, clean)` → `unknown`;
      tree null → `stale`; `('old', 'f', null, clean)` → `current`; `('old', 'g', null, clean)`
      → `stale`.
    - "readRecords asks git for HEAD's tree only for a moved gate": `readRecords($, TREE, BRANCH, 'abc')`
      over a `gate.json` with head `old` and tree `t1`, `git diff HEAD --binary` and
      `git ls-files --others` answering ``, `'git rev-parse HEAD^{tree}'` → `t1` → gate
      freshness `current`; the same gate with head `abc` runs no `git rev-parse HEAD^{tree}`.

    Done when: `claude plugin test plugins/workflow` passes, `tsc -p <the brief's tsconfig>`
    is clean, and the report shows the recipe run by hand in a scratch repository outside the
    project (or says the sandbox refused it): after editing, deleting and adding files,
    the tree it writes equals `HEAD^{tree}` after `git add -A && git commit` of the same
    files, and `git diff --cached` is unchanged by it
  - [x] **T7.3 — Input reader and schema** — tier: junior; depends on: T7.1; files:
    `ship/input.ts`, new `tests/ship-input.test.ts`; copy: `REPORT_SCHEMA` and `readReport` in
    `findings/model.ts`, `tests/plan-questions.test.ts` for the test layout.
    `OPEN_PR_SCHEMA` is `{ type: 'object', properties: {…}, required: ['worktree', 'title', 'why', 'changes', 'base'] }`
    with these properties and descriptions:
    - `worktree` (string): "Absolute path of the worktree whose branch to open"
    - `title` (string): "Conventional Commits header for the whole change (forge:git)"
    - `why` (string): "What and why: the problem, and the cause or motivation; one line"
    - `changes` (array of string): "One line per file or area: `<file or area>` — what changed"
    - `criteria` (array of `{ text: string, met: boolean, how: string }`, `required: ['text', 'met']`):
      "Acceptance criteria from the issue or plan, met or not, and how"
    - `notes` (array of string): "Follow-ups and out-of-scope notes; the mod adds the deferred gate rows"
    - `issues` (`{ closes: string[], refs: string[] }`): "Issues the pull request completes (Closes) and only touches (Refs), as #42 or owner/repo#42"
    - `base` (string): "The branch to merge into (forge:git, Base branch)"
    - `draft` (boolean): "Open it as a draft"

    `readShipInput` rules, in this order, answering the error string. Every text field goes
    through `safeLine` before it is checked or kept.
    - Not an object: `open_pr needs its input as an object.`
    - `worktree`, `title`, `why`, `base`: each a string, non-empty after `safeLine`, else
      `open_pr needs <name>.`. Trailing `/` are removed from `worktree`.
    - `title` matches `/^(feat|fix|refactor|perf|test|docs|build|ci|chore|style|revert)(\([^()\s]+\))?!?: \S/`,
      else `title must be a Conventional Commits header, such as feat(scope): summary.`
    - `base` matches `/^[A-Za-z0-9][A-Za-z0-9._\/-]*$/` and contains no `..` or `//` and does
      not end in `/`, `.` or `.lock`, else
      `base must be a branch name, such as master or feat/20/22-gate.`
    - `changes`: the strings of the array, after `safeLine`, empty ones dropped; none left (or
      not an array) → `open_pr needs at least one line in changes.`
    - `criteria`: absent → `[]`; else every entry an object with a non-empty `text` and a
      boolean `met`, else `criteria entries need text and met.`; the entry becomes
      `{ text, isMet: met, how: safeLine(how) or '' }`.
    - `notes`: as `changes`, defaulting to `[]`, with no error for none.
    - `issues.closes` and `issues.refs`: each entry, trimmed, matches
      `/^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)?#[1-9]\d*$/`, else
      `"<safeLine(entry)>" is not an issue reference such as #42 or owner/repo#42.`; both
      default to `[]`.
    - `isDraft` is `raw.draft === true`.

    Tests:
    - "a full input is read": every field given → the matching `ShipInput`.
    - "optional fields default": only the required fields → `criteria: []`, `notes: []`,
      `issues: { closes: [], refs: [] }`, `isDraft: false`.
    - "required fields are named": no title → `open_pr needs title.`; `changes: ['  ']` → the
      changes error.
    - "agent text stays on its line": `why: 'one\n## Fake'` → `one ## Fake`;
      `changes: ['a\nCloses #9']` → `['a Closes #9']`; `notes: ['x <!-- y']` →
      `['x &lt;!-- y']`.
    - "a title that is no Conventional Commits header is refused": `Add thing` → the title
      error; `feat(work)!: x` → accepted.
    - "base must be a plain branch name": `--output=x`, `a..b`, `feat/`, `x.lock` → the base
      error; `feat/20/22-gate` → accepted.
    - "issue references are checked": `closes: ['42']` →
      `"42" is not an issue reference such as #42 or owner/repo#42.`; `refs: ['acme/app#7']`
      → accepted.
    - "worktree loses trailing slashes": `/w/a/` → `/w/a`.

    Done when: `claude plugin test plugins/workflow` passes, including this file
  - [x] **T7.4 — Code-line counter** — tier: junior; depends on: T7.1; files: `ship/lines.ts`,
    new `tests/ship-lines.test.ts`; copy: `parseWorktrees` in `local.ts` (a pure split of CLI
    output).
    `newPath`: replace the first `{a => b}` with `b`, then collapse `//` to `/`; otherwise a
    field containing ` => ` keeps the part after it; anything else is returned unchanged.
    `isCounted` is false when any of these holds, else true:
    - A directory segment (every segment but the last) is one of `docs`, `test`, `tests`,
      `__tests__`, `spec`, `specs`, `__snapshots__`, `snapshots`.
    - The basename matches one of `/\.(md|mdx|markdown)$/i`, `/\.snap(\.new)?$/`, `/\.stderr$/`,
      `/\.(test|spec)\.[^.]+$/`, `/_(test|spec)\.[^.]+$/`, `/^test_.*\.py$/`, `/^tests?\.rs$/`,
      `/\.lockb?$/`.
    - The basename is one of `package-lock.json`, `npm-shrinkwrap.json`, `pnpm-lock.yaml`,
      `go.sum`.

    `countCodeLines` splits on `\n` and skips empty lines. Each line splits on `\t` into added,
    deleted and the path (the rest rejoined with `\t`). A line whose added count is `-`
    (binary) is skipped, as is one whose `newPath` is not counted; every other line adds its
    counts, and `files` counts those lines.
    Tests:
    - "renamed paths resolve to the new path": `src/a.ts` → `src/a.ts`; `old.ts => new.ts` →
      `new.ts`; `src/{old => new}/a.ts` → `src/new/a.ts`; `src/{ => sub}/a.ts` →
      `src/sub/a.ts`; `src/{sub => }/a.ts` → `src/a.ts`.
    - "what counts as code", a table: true for `src/sync.rs`, `src/latest.rs`,
      `src/contest/mod.rs`, `src/testing.ts`, `documentation/x.ts`; false for `README.md`,
      `CHANGELOG.mdx`, `docs/guide.txt`, `plugins/x/docs/a.ts`, `tests/api.rs`,
      `src/__tests__/a.ts`, `hooks/work/tests/fixtures.ts`, `spec/models/user_spec.rb`,
      `src/a.test.ts`, `src/a.spec.tsx`, `pkg/a_test.go`, `src/sync/tests.rs`, `test_api.py`,
      `src/__snapshots__/a.test.ts.snap`, `src/x.snap`, `ui/bad_borrow.stderr`, `Cargo.lock`,
      `yarn.lock`, `bun.lockb`, `package-lock.json`, `pnpm-lock.yaml`, `go.sum`.
    - "numstat is summed over code files only":
      `'10\t2\tsrc/a.ts\n5\t0\tREADME.md\n-\t-\tlogo.png\n3\t3\tsrc/{old => new}/b.ts\n7\t1\tCargo.lock\n'`
      → `{ added: 13, deleted: 5, files: 2 }`; `''` → `{ added: 0, deleted: 0, files: 0 }`.

    Done when: `claude plugin test plugins/workflow` passes, including this file
  - [x] **T7.5 — Refusal checks** — tier: junior; depends on: T7.1, T7.2 (the tests build a
    `GateRecord` with `tree`); files: `ship/refusals.ts`, new `tests/ship-refusals.test.ts`;
    copy: `PROTECTED` and `isProtectedBranch` from `plugins/forge/hooks/grants/model.ts` (copy,
    never import across plugins), the ranking in `pickPerBranch` in `forge.ts`.
    `isProtected`: `/^(main|master|develop|release\/.*)$/` matches, or
    `branch === defaultBranch`. `openPullFor`: among the pulls whose `branch` equals the given
    branch and whose state is `open` or `draft`, the one with the highest number, else null.
    `refusals` runs these private checks in this order and keeps every non-null result:
    1. `byImplementer` → `{ kind: 'implementer' }`
    2. `isProtected(branch, defaultBranch)` → `{ kind: 'protected-branch', branch }`
    3. `dirty.length > 0` → `{ kind: 'dirty-tree', files: dirty }`
    4. gate null or `kind === 'plan'` → `{ kind: 'no-gate' }`
    5. a code gate whose state is not `pass` → `{ kind: 'gate-not-passed', state }`
    6. a code gate in state `pass` whose freshness is not `current` →
       `{ kind: 'gate-not-current', freshness }` (a committed reviewed tree already reads as
       `current`, T7.2)
    7. `forge === null` → `{ kind: 'no-forge', host: origin?.host ?? null }`
    8. `pulls` has `error` → `{ kind: 'forge-unreadable', message: error }`
    9. `pulls` is an array and `openPullFor(pulls, branch)` is not null →
       `{ kind: 'pr-exists', number, url }`
    10. `numstat === null` → `{ kind: 'unknown-base', base: input.base }`
    11. `numstat !== null && ahead === 0` → `{ kind: 'no-commits', branch, base: input.base }`

    `refusalText`, every interpolated value through `safeLine`:
    - `not-a-worktree`: `<path> is not inside a git worktree; pass the worktree's absolute path.`
    - `elsewhere`: the reason itself
    - `detached`: `The worktree is on a detached HEAD; check out a branch first.`
    - `implementer`: `An implementer may not open a pull request; report back to the lead, who opens it.`
    - `protected-branch`: `<branch> is a protected branch; open pull requests from a working branch (forge:git).`
    - `dirty-tree`: `The worktree has uncommitted changes (<first 5 joined ", ">[ and <n> more]); commit them first: open_pr never commits.`
    - `no-gate`: `No gate written by the gate tool is recorded for this worktree (a gate.json written or edited by hand does not count); run workflow:review-gate first.`
    - `gate-not-passed`: `The gate is <state>, not pass; finish workflow:review-gate first.`
    - `gate-not-current`, stale: `The gate passed on other files than the worktree holds now; run workflow:review-gate again.`
    - `gate-not-current`, unknown: `Whether the gate still matches the worktree could not be checked; run workflow:review-gate again.`
    - `no-forge`, host null: `The worktree has no origin remote to open a pull request on.`
    - `no-forge` with a host: `Neither gh nor tea is logged in to <host>.`
    - `forge-unreadable`: `The open pull requests could not be read (<message>); try again.`
    - `pr-exists`: `#<number> is already open for this branch: <url>`
    - `unknown-base`: `origin/<base> does not exist; push the base branch first or name another.`
    - `no-commits`: `<branch> has no commits that origin/<base> lacks.`

    Tests start from `BASE`: input with base `master` and the other required fields, worktree
    `/w/t`, branch `feat/42-tz`, head `abc`, defaultBranch `master`, dirty `[]`, gate
    `{ head: 'abc', fingerprint: 'f', tree: null, at: '', kind: 'code', issue: null, state: 'pass', rows: [], freshness: 'current' }`,
    review null, origin `{ host: 'github.com', owner: 'acme', repo: 'app' }`, forge
    `{ kind: 'github' }`, pulls `[]`, numstat `'1\t0\tsrc/a.ts\n'`, ahead 1, byImplementer
    false.
    - "a clean, current, passing worktree is not refused": `refusals(BASE)` → `[]`.
    - "each reason is found alone", a table of override → kinds: byImplementer → implementer;
      branch `main`, `develop`, `release/1.2`, or `trunk` with defaultBranch `trunk` →
      protected-branch; dirty `['src/a.ts']` → dirty-tree; gate null, or kind `plan` →
      no-gate; state `blocked` → gate-not-passed; state `fixing` with freshness `stale` → only
      gate-not-passed; freshness `stale` → gate-not-current; forge null with origin host
      `git.example.com` → no-forge; pulls `{ error: 'gh pr: exit 1' }` → forge-unreadable; an
      open #5 on `feat/42-tz` with url `u5` → pr-exists 5 `u5`; a merged pull on the branch,
      or an open one on another branch → `[]`; numstat null → only unknown-base; ahead 0 →
      no-commits; branch `main` with dirty `['a']` → `[protected-branch, dirty-tree]` in that
      order.
    - "the newest open pull request of a branch is picked": open #5 and draft #8 → #8; only
      closed → null.
    - "each refusal reads as one sentence": every kind → its text above; 7 dirty files →
      `… (a, b, c, d, e and 2 more) …`; message `'bad\nline'` → `(bad line)`.

    Done when: `claude plugin test plugins/workflow` passes, including this file
  - [x] **T7.6 — Body and ask text** — tier: junior; depends on: T7.1; files: `ship/body.ts`,
    new `tests/ship-body.test.ts`; copy: `workOrder` in `findings/model.ts` (sections built,
    nulls filtered, joined).
    The input is already safe (T7.3); every other text the body places (a tool's `command`,
    `name` and `text`, a row's `id`, `finding` and `reason`) goes through `safeLine`.
    `buildBody` joins these sections with one blank line between them, with no trailing
    newline:
    1. `## What and why`, then `why`.
    2. `## Changes`: each change as `- <line>`, then
       `- Size: +<added> -<deleted> code lines in <files> file|files (not counting Markdown, docs, tests, snapshots and lockfiles)`,
       "file" only for 1.
    3. `## Acceptance criteria`, only when there are criteria: `- [x] <text>` or
       `- [ ] <text>`, plus ` — <how>` when `how` is not empty.
    4. `## Verification`:
       - With tools or results but `!isReviewCurrent`: the single line
         `- Review: stale (the last review is of an earlier state)` in place of the tool and
         review lines.
       - Otherwise each tool whose status is not `absent`, as ``- `<command ?? name>` — ran``
         or ``- `<command ?? name>` — failed to run: <text ?? 'no reason given'>``; then, when
         there are results, `- Review: <counts>`, plus ` (rules reviewed: <families>)` when
         there are families. Counts: `<n> pass`, `<n> fail`, `<n> manual`,
         `<n> not checked`, zeros left out, joined `, `. Families: from each result id,
         `/^([A-Z][A-Z0-9]*)-\d+$/` gives group 1 and `/^P\d+$/` gives `P`, each once, in
         first-seen order.
       - Always last, the gate line: no rows → `- Gate: pass, no findings`; else
         `- Gate: pass — <N> finding|findings: <counts>`, counting dispositions in the order
         `fixed`, `deferred`, `rejected`, then any other in first-seen order, zeros left out.
    5. `## Notes`, only when it has lines: each note as `- <note>`; each `deferred` row as
       `- Deferred <id>: <finding> — <reason>`; when `!isIntoDefault` and there are closing
       issues, ``- Merges into `<base>`, not the default branch: close <closes joined ", "> by hand after it merges.``
    6. Only when there are closes or refs: `Closes <ref>` per closing issue, then `Refs <ref>`
       per referenced one, one per line.

    `askText` answers
    `Open a [draft ]pull request on GitHub|Forgejo: <base> ← <branch>. Pushes <branch> to origin first.\n\nTitle: <'WIP: ' for a Forgejo draft><title>\n\n<body>`.
    Tests:
    - "a minimal body": why `The PR body was written by hand.`, changes
      ``['`ship/` — open_pr tool']``, no tools, results or rows, lines
      `{ added: 10, deleted: 2, files: 1 }`, `isIntoDefault` true → exactly
      ``## What and why\nThe PR body was written by hand.\n\n## Changes\n- `ship/` — open_pr tool\n- Size: +10 -2 code lines in 1 file (not counting Markdown, docs, tests, snapshots and lockfiles)\n\n## Verification\n- Gate: pass, no findings``
    - "a full body": why `W`, changes `['C1']`, base `epic`, criteria
      `[{ text: 'opens on GitHub', isMet: true, how: 'tested' }, { text: 'Forgejo drafts', isMet: false, how: 'tea has no draft flag' }]`,
      notes `['N1']`, issues `{ closes: ['#23'], refs: ['#20'] }`; tools `test`
      (`claude plugin test plugins/workflow`, ran), `tsc` (no command, failed-to-run,
      `types missing`), `scanner` (absent); results `GENERAL-2` pass, `P5` pass, `GENERAL-18`
      manual, `clippy::x` fail; rows F1 fixed, F2 deferred with finding
      `GENERAL-18 src/a.ts retry path untested` and reason `covered by #31`, F3 rejected (rows
      as full `GateRow` literals: `rule`, `file`, `line`, `status` null, `verification`
      null); lines `{ added: 120, deleted: 30, files: 7 }`, `isIntoDefault` false → exactly
      ``## What and why\nW\n\n## Changes\n- C1\n- Size: +120 -30 code lines in 7 files (not counting Markdown, docs, tests, snapshots and lockfiles)\n\n## Acceptance criteria\n- [x] opens on GitHub — tested\n- [ ] Forgejo drafts — tea has no draft flag\n\n## Verification\n- `claude plugin test plugins/workflow` — ran\n- `tsc` — failed to run: types missing\n- Review: 2 pass, 1 fail, 1 manual (rules reviewed: GENERAL, P)\n- Gate: pass — 3 findings: 1 fixed, 1 deferred, 1 rejected\n\n## Notes\n- N1\n- Deferred F2: GENERAL-18 src/a.ts retry path untested — covered by #31\n- Merges into `epic`, not the default branch: close #23 by hand after it merges.\n\nCloses #23\nRefs #20``
    - "a stale review is not quoted": the full input with `isReviewCurrent` false → the
      Verification section is
      `- Review: stale (the last review is of an earlier state)\n- Gate: pass — 3 findings: 1 fixed, 1 deferred, 1 rejected`.
    - "record text stays on its line": F2's reason `covered\n## Injected <!-- x` → the line
      `- Deferred F2: GENERAL-18 src/a.ts retry path untested — covered ## Injected &lt;!-- x`.
    - "the ask names forge, base, branch and title": `askText('github', { base: 'master', branch: 'feat/42-tz', title: 'feat(x): y', body: 'B', isDraft: false })`
      → `Open a pull request on GitHub: master ← feat/42-tz. Pushes feat/42-tz to origin first.\n\nTitle: feat(x): y\n\nB`;
      Forgejo with `isDraft` → starts `Open a draft pull request on Forgejo:` and contains
      `Title: WIP: feat(x): y`.

    Done when: `claude plugin test plugins/workflow` passes, including this file
  - [x] **T7.7 — Forge commands, the grant query and the grant reading** — tier: junior;
    depends on: T7.1; files: `ship/command.ts`, new `tests/ship-command.test.ts`; copy: the argv
    style of `readGitHub` in `github.ts`. Every agent-supplied value goes into one argv element
    in `--flag=value` form, so it is never read as a flag and never meets a shell:
    - `pushArgv(b)` → `['git', 'push', '-u', 'origin', b]` (git refuses branch names starting
      with `-`).
    - `createCommand` for github →
      `['gh', 'pr', 'create', '--repo', '<host>/<owner>/<repo>', '--base=<base>', '--head=<branch>', '--title=<title>', '--body-file=-']`,
      plus `'--draft'` for a draft, with stdin `body`.
    - `createCommand` for forgejo →
      `['tea', 'pulls', 'create', '--login', <forge.login.name>, '--repo', '<owner>/<repo>', '--base=<base>', '--head=<branch>', '--title=<'WIP: ' for a draft><title>', '--description=<body>']`,
      stdin null.
    - `cliName`: `gh` for github, `tea` for forgejo.
    - `grantQuery` → null when the worktree, base or branch contains `'`; else
      `cd '<worktree>' && gh pr create --base '<base>' --head '<branch>'`, with
      `tea pulls create` in place of `gh pr create` for forgejo. It is only asked of the
      engine (T7.10), never run.
    - `sessionGrant(reason, branch)` → the grant id when `reason` matches
      `/^forge grant (G\d+): open-pr on branch (.+) of ([^\s,]+), for this session$/` and group
      2 equals `branch`; else null. A `once` grant (`…, once`) answers null.
    - `prUrl` → the first match of `/https?:\/\/\S+\/pulls?\/\d+/`, else null.

    Tests:
    - "gh and tea argv", a table of {github, forgejo with login `cb`} × {draft, not draft},
      origin `{ host: 'github.com', owner: 'acme', repo: 'app' }`, base `master`, branch
      `feat/42-tz`, title `feat(x): y`, body `B` → the exact argv and stdin above.
    - "an agent's text stays one argument": title `feat: x --repo=evil/app` and body
      `--draft\n; rm -rf ~` → the gh argv has exactly 9 elements, `--title=feat: x --repo=evil/app`
      among them, and stdin is the body unchanged; the tea argv ends with
      `--description=--draft\n; rm -rf ~`.
    - "the grant query": github, `/w/t`, `master`, `feat/42-tz` →
      `cd '/w/t' && gh pr create --base 'master' --head 'feat/42-tz'`; forgejo → the same with
      `tea pulls create`; branch `it's` → null.
    - "only a session grant on the branch counts":
      `forge grant G1: open-pr on branch feat/42-tz of github.com/acme/app, for this session`
      → `G1`; the same ending `, once` → null; on branch `feat/other` → null; `undefined` →
      null; `Bash(gh pr create:*)` → null.
    - "the link is read from either CLI": `'https://github.com/acme/app/pull/7\n'` → that URL;
      `'Creating pull request for feat/x into master in acme/app\n\nhttps://github.com/acme/app/pull/7\n'`
      → that URL; `'#3 feat: x (open)\nhttps://codeberg.org/me/app/pulls/3\n'` → the codeberg
      URL; `''` and `'done'` → null.

    Done when: `claude plugin test plugins/workflow` passes, including this file
  - [x] **T7.8 — Pin what `open_pr` reads from forge** — tier: junior; files:
    `plugins/forge/hooks/grants/tests/parse.test.ts`; copy: the existing `intentOf` cases in
    that file. Add a test "the open_pr grant query reads as an open-pr intent, and its grant
    reads as workflow expects", with a comment that the workflow mod's `ship/command.ts`
    (`grantQuery`, `sessionGrant`) depends on both:
    - `readIntent(readCommand("cd '/w/t' && gh pr create --base 'master' --head 'feat/42-tz'")!.argv)`
      → `action` `open-pr`, `branch` `feat/42-tz`, and `readCommand(…).cwd` is `/w/t`
    - the same with `tea pulls create` → `open-pr`, branch `feat/42-tz`
    - `describeGrant({ action: 'open-pr', target: { kind: 'branch', repo: 'github.com/acme/app', branch: 'feat/42-tz' }, span: 'session' })`
      → `open-pr on branch feat/42-tz of github.com/acme/app, for this session`; with span
      `once` → it ends `, once`

    Done when: `claude plugin test plugins/forge` passes
  - [x] **T7.9 — Ready to ship item** — tier: junior; depends on: T7.2; files:
    `inbox/collect.ts`, `inbox/yolo.ts`, `view/inbox.tsx`, new `tests/ready-to-ship.test.tsx`;
    copy: `gateItems` in `inbox/collect.ts`, the host and digest seeding of
    `tests/gate-inbox.test.tsx`, the GitHub host of `tests/github.test.tsx`.
    Changes:
    - `InboxKind` gains `'ship'`; `KIND_ORDER` appends it last; `SHORTHANDS.ship` is
      `['Commit, push and open the PR', 'Commit only', 'Not yet']`; new
      `const COMMITTED_SHORTHANDS = ['Push and open the PR', 'Not yet']`.
    - New `shipItems(checkout: Checkout): InboxItem[]`, appended in `checkoutItems` after
      `planItems`.
    - `isYoloable` answers false for `'ship'` too; its comment adds "or ship a branch".
    - `LABEL.ship` in `view/inbox.tsx` is `{ mark: '▲', tone: 'success', name: 'ready to ship' }`.

    `shipItems` answers one item when all of these hold, else `[]`:
    - `writtenGate(checkout)` is not null, with `kind === 'code'`, `state === 'pass'` and
      `freshness === 'current'` (T7.2 makes a committed reviewed tree current)
    - `checkout.branch !== null`
    - `board.forge.get(checkout.repo)?.kind === 'ok'`
    - `board.pullRequests.get(checkout.path)?.state` is neither `open` nor `draft`

    The item: key `s:<path>:<checkout.head>:<gate.head>:<gate.fingerprint>` (a commit shows it
    again), kind `'ship'`, branch `checkout.branch`, title `Ready to ship <branch>`, detail
    `gate passed on the current files[, <n> deferred]; <committed or uncommitted>; no pull request yet`
    (n counts `deferred` rows; `committed` when `checkout.changed === 0`), shorthands
    `[...COMMITTED_SHORTHANDS]` when committed, else `[...SHORTHANDS.ship]`, prompt
    `Ship <branch> (gate passed, no pull request yet)`, question null, settles null; title,
    detail and prompt through `oneLine`.
    Test host: origin `git@github.com:acme/app.git`, `gh pr list` → `[]`,
    `git diff HEAD --binary` → ``, `git ls-files --others` → ``, heads `{ [TREE]: 'abc' }`,
    `changes: 2`, and a `gate.json`
    `{ version: 1, kind: 'code', branch: 'feat/42-tz', head: 'abc', fingerprint: await sha256(''), tree: 't1', at: '2026-12-10T17:00:00Z', issue: null, state: 'pass', rows: [] }`
    with its digest seeded in the store under `gateDigestsKey(ROOT)`.
    Tests:
    - "a current passing gate without a pull request offers Ready to ship": the titles of
      `await openInbox($)` contain `Ready to ship feat/42-tz`, with the three shorthands.
    - "a committed reviewed tree offers push and open": heads `{ [TREE]: 'def' }`,
      `changes: 0`, `'git rev-parse HEAD^{tree}'` → `t1` → the item, shorthands
      `Push and open the PR`, `Not yet`.
    - "a stale, blocked, hand-written or already opened branch offers nothing": each → no
      `Ready to ship` title: fingerprint `old`; state `blocked`; no digest in the store;
      `gh pr list` →
      `[{"number":5,"state":"OPEN","isDraft":false,"url":"https://github.com/acme/app/pull/5","branch":"feat/42-tz","commit":"abc","comments":0,"checks":[]}]`.
    - "YOLO never ships": `ask($, 'Which flag?')`, open the inbox, press `yolo` →
      `trace.prompts[0]` does not contain `Ship feat/42-tz`, and the titles still contain
      `Ready to ship feat/42-tz`.

    Done when: `claude plugin test plugins/workflow` passes with the existing inbox tests
    unchanged
  - [x] **T7.10 — Facts reader and the `open_pr` tool** — tier: standard (engine hook
    semantics, I/O across modules, and the path that writes to a forge); depends on: T7.2,
    T7.3, T7.4, T7.5, T7.6, T7.7; files: new `ship/facts.ts`, new `ship/register.ts`,
    `register.tsx`, `gate/tool.ts` (only `export` on `repoOf`), `tests/fixtures.ts`, new
    `tests/open-pr.test.tsx`, new `tests/open-pr-forgejo.test.tsx`; copy: `runGate` in
    `gate/tool.ts` (worktree, foreign check, `repoOf`), `gate/register.ts` for the hook
    shape, the `tool.check` on the grant tool in `plugins/forge/hooks/grants/register.tsx`, the
    `classic.PermissionRequest` allow in `plugins/forge/hooks/grants/tests/grants.test.tsx`, the
    base `tool.check` handler in `tests/limits-hook.test.tsx`.
    `ship/facts.ts`:
    `readShipFacts($: EngineInterface, input: ShipInput, agentId: string | undefined): Promise<ShipFacts | Refusal>`:
    1. `rootOf($, input.worktree)`; null → `not-a-worktree`. `foreignWorktree`, then
       `repoOf`; a reason → `elsewhere`. `branchOf`; null → `detached`. `git rev-parse HEAD`
       through `capture`; null → `elsewhere` with `git could not read the HEAD of <worktree>.`
    2. `records = await readRecords($, worktree, branch, head)`. The gate counts only when
       `records.gate.digest === await gateDigestIn($, repo, branch)`, read from the store now,
       not from the board's cache; else it is null. A `gate.json` an agent wrote or edited is
       no gate (#33 lists what an agent can still game; not solved here).
    3. `review` is `readReviewFile(await readJson($, <recordsDir>/review.json))`.
    4. `dirty`: the paths (`line.slice(3)`) of
       `git status --porcelain -- . :(exclude).tasks/` (`FINGERPRINT_PATHS`); a failed
       command gives `['(git status failed)']`.
    5. `defaultBranch`: `git symbolic-ref --short refs/remotes/origin/HEAD`, `origin/`
       stripped, null on failure.
    6. `origin` from `readOrigin`, `forge` from `reachHost(origin.host)`.
    7. `pulls`: `[]` without a forge; `readGitHub($, origin)`; or
       `readForgejo($, origin, forge.login, [{ name: branch, head }, { name: input.base, head: null }])`.
       A rejection becomes `{ error: messageOf(error) }`.
    8. `numstat`: `git diff --numstat -M origin/<base>...HEAD`; `ahead`:
       `git rev-list --count origin/<base>..HEAD` as a number, null on failure.
    9. `byImplementer`: `agentId !== undefined && await isImplementer($, agentId)`.

    `bodyFactsOf(facts: ShipFacts): BodyFacts`: `tools` and `results` from `review` (else
    `[]`); `isReviewCurrent` when the review's `head` and `fingerprint` equal the gate's;
    `rows` from the gate; `lines` from `countCodeLines(numstat ?? '')`; `isIntoDefault` when
    `defaultBranch` is null or equals `base`.

    `ship/register.ts`: `OPEN_PR_TOOL = 'open_pr'`, `OPEN_PR_NAME = 'mcp__workflow__open_pr'`,
    `registerShipTool($)` (description: "Open the pull request of a worktree whose review gate
    passed on its current files. Give the title, what and why, the changes, acceptance
    criteria, notes, issues and base; the mod adds Verification, the deferred gate rows, the
    code-line count and the closing lines, shows the person the exact title and body (a
    session open-pr grant skips that), pushes the branch and opens the pull request on GitHub
    or Forgejo. It never commits."), and `registerShipHooks(on: On)`.
    - `prepare($, raw: unknown, agentId)` answers `{ refused: string }` or the ready pull
      request: `readShipInput` (an error string → refused), `readShipFacts` (a `Refusal` →
      refused), `refusals` (any → refused, the texts joined by a space). Every refusal reads
      `open_pr refused: <text>`. Otherwise it builds `body = buildBody(bodyFactsOf(facts))`,
      the `PullRequestDraft`, `createCommand`, `grantQuery`, and
      `snapshot = JSON.stringify({ head, forge: forge.kind, ...draft })`.
    - A module map `approved: Map<string, string>` from `tool_use_id` to the snapshot the
      person was shown, at most 20 entries, oldest dropped.
    - `tool.check` on `OPEN_PR_NAME`: `await next(e)`, a deny passed through; `prepare` with
      `e.input` and `e.agentId`, a refusal → `{ decision: 'deny', reason }`; with a
      `tool_use_id`, `approved.set(id, snapshot)`; then, when the query is not null,
      `$.tool.check({ tool: 'Bash', input: { command: query } })` (no `tool_use_id`, so forge
      records no use and keeps a `once` grant). When that answers `allow` and
      `sessionGrant(reason, branch)` is not null, answer `{ decision: 'allow', reason }`;
      otherwise `{ decision: 'ask', reason: askText(forge.kind, draft) }`. A settings rule
      allowing `gh pr create` or a `once` grant still asks. `.catch` →
      `{ decision: 'deny', reason: 'open_pr could not be checked: <safeLine(message)>; nothing was pushed or opened.' }`.
    - `tool.run` on `OPEN_PR_NAME`: `prepare` again with `e` and `e.agentId`; a refusal →
      `{ deny }`. Take and delete `approved.get(e.tool_use_id)`; missing or not equal to the
      new snapshot → `{ deny: 'open_pr refused: the branch, the gate or the body changed after the check, or the check was not seen; nothing was pushed or opened. Call open_pr again.' }`.
      Run `pushArgv(branch)` with `$.process.run` in the worktree (timeout 120 s); non-zero →
      `{ deny: 'git push failed: <safeLine(first stderr line)>. Nothing was opened.' }`. Run
      the `PrCommand` in the worktree with its `stdin` (timeout 120 s); non-zero →
      `{ deny: '<cliName> failed after the push: <safeLine(first stderr line)>. <branch> is pushed; no pull request was opened.' }`.
      Then `void refreshForge($).catch(() => undefined)` and answer `{ result }`:
      `Opened <prUrl(stdout) ?? 'the pull request'> (<base> ← <branch>[, draft]).`, then
      where they apply ` Its base <base> is the branch of #<n> (<url>): register the stack with the using-github-stacks skill.`
      (GitHub, `openPullFor(pulls, base)` not null) and
      ` It merges into <base>, not the default branch: close <closes joined ", "> by hand after it merges.`,
      and always ` Offer workflow:watch-pr to follow it.`. `.catch` →
      `{ deny: 'open_pr failed: <safeLine(message)>. Check whether <branch> was pushed before calling it again.' }`.
    - `register.tsx`: `await registerShipTool($).catch(registrationFailed($, 'pull request'))`
      after `registerGateTool`, and `registerShipHooks(on)` after `registerGateHooks(on)`.
    - `tests/fixtures.ts`: `Trace` gains `stdin: Map<string, string>`, filled by
      `process.run` with `command line → e.init.stdin` when stdin is given.

    `tests/open-pr.test.tsx` host: `WORKTREE_COMMANDS`, `git remote get-url origin` →
    `git@github.com:acme/app.git`, `gh pr list` → `[]`, `git rev-parse --show-toplevel` →
    TREE, `git branch --show-current` → `feat/42-tz`, `git status --porcelain` → ``,
    `git diff HEAD --binary` → ``, `git ls-files --others` → ``,
    `git symbolic-ref --short refs/remotes/origin/HEAD` → `origin/master`,
    `git diff --numstat` → `'10\t2\tsrc/a.ts\n3\t0\tREADME.md\n'`,
    `git rev-list --count origin/` → `2`, `git push` → ``, `gh pr create` →
    `https://github.com/acme/app/pull/7`; heads `{ [TREE]: 'abc' }`; a `gate.json` (pass, code,
    head `abc`, fingerprint `sha256('')`, tree `t1`, rows F1 fixed with reason `propagated`
    and F2 deferred with finding `GENERAL-18 src/a.ts retry path untested` and reason
    `covered by #31`) whose digest is seeded under `gateDigestsKey(ROOT)`; INPUT
    `{ worktree: TREE, title: 'feat(workflow): open pull requests in one step', why: 'Pull request bodies were assembled by hand.', changes: ['`ship/` — the open_pr tool'], issues: { closes: ['#23'] }, base: 'master' }`;
    a base `tool.check` handler answering `ask` for every tool, except a Bash line, which gets
    a verdict the test sets, recording the command it was asked.
    Tests:
    - "open_pr asks with the exact title and body":
      `$.tool.check({ tool: 'mcp__workflow__open_pr', input: INPUT })` → `ask`, reason exactly
      ``Open a pull request on GitHub: master ← feat/42-tz. Pushes feat/42-tz to origin first.\n\nTitle: feat(workflow): open pull requests in one step\n\n## What and why\nPull request bodies were assembled by hand.\n\n## Changes\n- `ship/` — the open_pr tool\n- Size: +10 -2 code lines in 1 file (not counting Markdown, docs, tests, snapshots and lockfiles)\n\n## Verification\n- Gate: pass — 2 findings: 1 fixed, 1 deferred\n\n## Notes\n- Deferred F2: GENERAL-18 src/a.ts retry path untested — covered by #31\n\nCloses #23``,
      and the Bash line asked was `cd '<TREE>' && gh pr create --base 'master' --head 'feat/42-tz'`.
    - "only a session open-pr grant lets it through": Bash verdict `allow` with reason
      `forge grant G1: open-pr on branch feat/42-tz of github.com/acme/app, for this session`
      → `allow`; the same ending `, once` → `ask`; `allow` with rule `Bash(gh pr create:*)`
      and no reason → `ask`; a session grant on branch `feat/other` → `ask`.
    - "it refuses what create-pr refuses", each a `deny` whose reason starts
      `open_pr refused: ` and contains: worktree ROOT on `main` → `main is a protected branch`;
      `git status --porcelain` → ` M src/a.ts` → `uncommitted changes (src/a.ts)`; gate
      fingerprint `old` → `other files than the worktree holds`; no digest in the store →
      `No gate written by the gate tool`; `gh pr list` with an open #5 on the branch →
      `#5 is already open for this branch: https://github.com/acme/app/pull/5`; an
      implementer's call (spawned `workflow:junior-implementer`, its `agentId`) →
      `An implementer may not open a pull request`.
    - "a committed reviewed tree can be shipped": gate head `old` and tree `t1`, heads
      `{ [TREE]: 'abc' }`, `git rev-parse HEAD^{tree}` → `t1` → `ask`; → `t2` → `deny`
      containing `other files than the worktree holds`.
    - "on approval it pushes, then opens with gh, the body on stdin": with a
      `classic.PermissionRequest` allow, `$.tool.call({ tool: 'mcp__workflow__open_pr', ...INPUT })`
      → result
      `Opened https://github.com/acme/app/pull/7 (master ← feat/42-tz). Offer workflow:watch-pr to follow it.`;
      `git push -u origin feat/42-tz` comes before
      `gh pr create --repo github.com/acme/app --base=master --head=feat/42-tz --title=feat(workflow): open pull requests in one step --body-file=-`;
      `trace.stdin` of that line is the body of the ask above.
    - "a change after the approval opens nothing": the `classic.PermissionRequest` handler
      replaces `review.json` with one whose head and fingerprint equal the gate's and that
      holds a tool `test` that ran → a deny containing `changed after the check`, and no
      `git push` in the calls.
    - "a stacked base on GitHub names the stack skill": base `feat/20/22-gate` with an open
      #9 on that branch → the result contains
      `Its base feat/20/22-gate is the branch of #9 (https://github.com/acme/app/pull/9): register the stack with the using-github-stacks skill.`
    - "a failed push opens nothing": `git push` exit 1 →
      `git push failed: not found. Nothing was opened.`, and no `gh pr create` in the calls.
    - "a failed gh after the push says the branch is pushed": `gh pr create` exit 1 →
      `gh failed after the push: not found. feat/42-tz is pushed; no pull request was opened.`

    `tests/open-pr-forgejo.test.tsx` (its own file, since forge detection is cached per
    module): tea login `[{"name":"cb","url":"https://codeberg.org","user":"me"}]`, origin
    `git@codeberg.org:me/app.git`, `gh auth status` exit 1, `tea api` → `[]`,
    `tea pulls create` → `https://codeberg.org/me/app/pulls/3`, INPUT with `draft: true` →
    the ask starts `Open a draft pull request on Forgejo:` and holds
    `Title: WIP: feat(workflow): open pull requests in one step`; after approval the calls
    hold
    `tea pulls create --login cb --repo me/app --base=master --head=feat/42-tz --title=WIP: feat(workflow): open pull requests in one step --description=## What and why`
    (the line goes on with the body), and the result starts
    `Opened https://codeberg.org/me/app/pulls/3 (master ← feat/42-tz, draft).`

    If the test engine's `tool.run` does not carry the `tool_use_id` its `tool.check` saw, or
    a `$.tool.check` from inside a `tool.check` hook does not reach the test's handler, stop
    and report.
    Done when: `claude plugin test plugins/workflow` passes, `tsc -p <the brief's tsconfig>`
    is clean and `claude plugin validate plugins/workflow` passes
  - [x] **T7.11 — README, skills and grant text** — tier: junior; files: `README.md`,
    `plugins/workflow/skills/implement/SKILL.md`, `plugins/workflow/skills/review-gate/SKILL.md`,
    `plugins/forge/skills/grant/SKILL.md`; copy: the wording of the neighbouring paragraphs.
    `README.md`:
    - In the **Needs you** row, "and the unanswered bullets of a plan's `## Open questions`."
      becomes "the unanswered bullets of a plan's `## Open questions`, and **Ready to ship**
      for a worktree whose gate passed on its current files and whose branch has no open
      pull request (Commit, push and open the PR · Commit only · Not yet; Push and open the
      PR · Not yet once committed; never decided by Let the agent decide)."
    - After "so a review never looks current after the code moved on.", add: "A gate also
      stays current after you commit exactly the files it passed on: it records their git
      tree."
    - "Nothing is ever written to the forge." becomes "The sidebar writes nothing to the
      forge; only `open_pr` does, after you approve it or under your `open-pr` grant."
    - After the reviewers paragraph (ending "a FAIL that states it."), add:
      "`mcp__workflow__open_pr` opens a worktree's pull request in one step. The lead gives
      the title, what and why, the changes, acceptance criteria, notes, the issues it closes
      or refers to, the base and whether it is a draft; each field is kept to one line. The
      mod refuses a protected branch, uncommitted changes (`.tasks/` aside), a gate the gate
      tool did not write or that is not `pass` on the current files, a base on `origin` the
      branch has no commits over, a branch that already has an open pull request, and a call
      from an implementer. Otherwise it adds Verification from `review.json`'s tools and the
      gate's counts, the deferred gate rows under Notes, the code-line count
      (`git diff --numstat origin/<base>...HEAD` without Markdown, `docs/`, tests, snapshots
      and lockfiles) and the `Closes`/`Refs` lines, and shows you the exact title and body to
      approve. It then runs `git push -u origin <branch>` and `gh pr create` with the body on
      stdin, or `tea pulls create` with a `WIP: ` title for a draft, never through a shell;
      if anything changed between your approval and the run, it opens nothing. When the base
      is another open pull request's branch on GitHub it says to register the stack with
      `using-github-stacks`. It never commits."
    - In the Grants section, before "The full rules are in `forge:grant`.", add: "`open_pr`
      runs without asking only under a session `open-pr` grant for its branch, which also
      covers the push it makes; a `once` grant still asks."
    - Under `## Workflow plugin`, the sentence ending "commit, push and pull request stay
      with you." (it wraps over two lines) ends "commit, push and pull request stay with you
      (`open_pr` asks before it pushes and opens one)."

    `plugins/workflow/skills/implement/SKILL.md`:
    - In the "**You never:**" paragraph, right after the closing parenthesis of "(nor let an
      implementer: … covers it)", add " — unless the user asks, for example by answering
      **Ready to ship**".
    - The Next steps bullet becomes: "**Next steps** (only on request): commit as
      `forge:git` describes, then open the pull request with `mcp__workflow__open_pr` (it
      pushes and opens once the user approves the exact title and body); without the `/work`
      mod, `pulls:create-pr`".
    - A `## Ready to ship` section before `## Report`: "When the user answers **Ready to
      ship**: *Commit, push and open the PR*: commit exactly the reviewed files as `forge:git`
      describes (named files only), then call `mcp__workflow__open_pr` with the worktree, a
      Conventional Commits title, what and why, one line per change, the plan's acceptance
      criteria, `Closes` for the plan's issue, and the base. *Push and open the PR*: the same
      without the commit. *Commit only*: commit and stop. *Not yet*: do nothing. Committing
      exactly the reviewed files keeps the gate current; any other change needs the gate
      again."

    `plugins/workflow/skills/review-gate/SKILL.md`, at the end of `## Return`: "The gate
    records the git tree of the files it passed on, so committing exactly those files keeps
    it current for `open_pr` and **Ready to ship**."

    `plugins/forge/skills/grant/SKILL.md`, after the table: "The `/work` mod's `open_pr` tool
    honours only a `session` `open-pr` grant for its branch; it covers the push `open_pr`
    makes, and a `once` grant still asks."

    Done when: `grep -c "open_pr" README.md plugins/workflow/skills/implement/SKILL.md plugins/workflow/skills/review-gate/SKILL.md plugins/forge/skills/grant/SKILL.md`
    prints at least 1 for each file, `grep -c "Nothing is ever written to the forge" README.md`
    prints 0, and `claude plugin validate plugins/workflow` passes

PR 5, #24: task waves and the plan check

- [ ] **T8 — `run_tasks`, `task_done` and the plan check** (GENERAL-1, -2, -13 to -19; junior steps T8.1–T8.4 run as one wave; T8.6 and T8.7 are one implementer each; paths below are under `plugins/workflow/` unless they start with `plugins/`; needs the two-layer plan change merged: `workUnits`, `PlanTask.parent`, the dotted `TASK_ID` in `runs.ts`) — done when:
  `claude plugin test plugins/workflow` passes, with tests showing: the ready wave picked
  from work units (a step also waiting on its task's dependencies), overlapping files held
  back and running units skipped; one background spawn per unit with the right agent and
  brief; `task_done` ticking only its own line and refusing a task with unticked steps; and
  the plan check's context for a plan with no Branch line and no done-whens. Also: T8.5's
  finding is recorded under `## Deviations`, and in a live session `run_tasks` on a small
  plan shows its units as running in the `/work` Tasks tab and their reports reach the lead
  - [x] **T8.1 — Task blocks and their `files:`** — tier: junior; files: `hooks/work/tasks/files.ts`, `hooks/work/tests/tasks-files.test.ts`;
    copy: the `TASK_LINE` and `ID_AND_TITLE` regexes and the `readTasks` loop in
    `hooks/work/plan.ts`, and `hooks/work/tests/plan-questions.test.ts` for the test file
    (`import { expect, test } from 'claude-code/testing'`, a `lines.join('\n')` helper);
    adds, each export with a one-line doc comment: `taskBlocks(text)` runs on `prose(text)` (from `../plan`). For each line matching
    `/^(\s*)- \[[ xX]\] \*\*(.+?)\*\*/`, it builds one block: that line, plus the lines
    after it that are deeper-indented than it and are not task lines themselves. A blank
    line, a task line, or a line indented no deeper ends the block. Each line is trimmed
    and the lines are joined with one space. The key is `/^(T\d+(?:\.\d+)*)\s*[—–-]/` on the
    bold text, or the bold text trimmed (`Review`); entries are in plan order.
    `filesOf(block)`: find `/\bfiles:/`; take the text after it up to the first `;` outside
    backticks (or the end); collect every `` `…` `` span in it, trimmed; expand one
    `{a,b,c}` group per span into one path per item; drop duplicates, keeping the first
    order. No `files:` gives `[]`. Tests (one `test()` each):
    "a wrapped task is one block": ``"- [ ] **T1 — Parse** — tier: junior; files: `a.ts`,\n  `b.ts`; done when: tests pass\n- [x] **T2 — Show** — files: `c.ts`"`` →
    `T1` ↦ ``"- [ ] **T1 — Parse** — tier: junior; files: `a.ts`, `b.ts`; done when: tests pass"``, `T2` ↦ ``"- [x] **T2 — Show** — files: `c.ts`"``;
    "a step is its own block": ``"- [ ] **T1 — Parse** — done when: x\n  - [ ] **T1.1 — Lexer** — files: `lex.ts`;\n    done when: y\n  - [ ] **T1.2 — Parser**"`` →
    `T1` ↦ `"- [ ] **T1 — Parse** — done when: x"`, `T1.1` ↦ ``"- [ ] **T1.1 — Lexer** — files: `lex.ts`; done when: y"``, `T1.2` ↦ `"- [ ] **T1.2 — Parser**"`;
    "a blank or shallower line ends a block": ``"- [ ] **T1 — A** — files: `a.ts`\n\n  Not part of it.\n- [ ] **Review** — passes\nAfter."`` →
    `T1` ↦ ``"- [ ] **T1 — A** — files: `a.ts`"``, `Review` ↦ `"- [ ] **Review** — passes"`;
    "a fenced example is no block": ``"```markdown\n- [ ] **T9 — example**\n```\n- [ ] **T1 — real**"`` → keys `['T1']`;
    filesOf: ``"files: `a.ts`, `b/c.ts`; done when: y"`` → `['a.ts', 'b/c.ts']`;
    ``"files: new `gate/` (tool, model), `records.ts`; reuse: `fingerprint`"`` → `['gate/', 'records.ts']`;
    ``"files: `plugins/forge/hooks/grants/{spec,intent,model}.ts`, forge grant skill"`` → `['plugins/forge/hooks/grants/spec.ts', 'plugins/forge/hooks/grants/intent.ts', 'plugins/forge/hooks/grants/model.ts']`;
    ``"tier: standard; done when: `x` passes"`` → `[]`;
    ``"files: `a.ts` (beside T1.2)"`` → `['a.ts']`;
    ``"reuse: `old.ts`; files: `a.ts`"`` → `['a.ts']`;
    ``"files: `a.ts`, `a.ts`"`` → `['a.ts']`;
    done when: `claude plugin test plugins/workflow` passes, `tests/tasks-files.test.ts` included
  - [x] **T8.2 — Wave picker** — tier: junior; files: `hooks/work/tasks/waves.ts`, `hooks/work/tests/tasks-waves.test.ts`;
    copy: `waitsFor` in `hooks/work/view/tasks.tsx`, word for word, now exported from here (the
    view keeps its own copy until T8.6 removes it); `workUnits` from `../plan`; the test file as in T8.1,
    with tasks built by `parsePlan('p', lines.join('\n')).tasks`; adds, each export with a one-line doc comment:
    `export type WaveInput = { tasks: readonly PlanTask[]; files: ReadonlyMap<string, readonly string[]>; running: ReadonlySet<string>; only: readonly string[] | null }`,
    `export type Wave = { start: PlanTask[]; heldBack: PlanTask[]; waiting: PlanTask[] }` (`PlanTask` from `../state`);
    `overlaps(a, b)`: for each path, trim it, drop a leading `./` and a trailing `/`,
    split it on `/` and drop empty and `.` segments. True when the shorter list's
    segments appear as a contiguous run in the longer one (for equal lengths, the lists
    are equal). Two segments match when they are equal, or when one contains `*` and
    matches the other as a glob, `*` standing for any characters.
    `pickWave({ tasks, files, running, only })`: the candidates are `workUnits(tasks)`
    that are not done, whose ID matches `/^T\d+(\.\d+)*$/`, are not in `running`, and,
    when `only` is not null, whose ID or `parent` is in `only`. A candidate is `waiting`
    when some ID in `waitsFor(unit, tasks)` names a task of `tasks` that is not done; an
    ID the plan does not have does not block. The others, in plan order, go to `start`
    unless they clash with a unit already in `start` or in `running`, in which case they
    go to `heldBack`. Two units clash when any of their files `overlaps`, or when either
    has no files (no entry in `files`, or an empty one). All three lists keep plan order.
    Tests (`files` written as `{id: [...]}`; `running` and `only` are empty / null unless
    given):
    "disjoint ready units all start": `[x] T1`, `T2 depends on: T1`, `T3 depends on: T1`; files `{T2:['a.ts'], T3:['b.ts']}` → start `[T2, T3]`, heldBack `[]`, waiting `[]`;
    "an overlap with an earlier pick is held back": ready `T2`, `T3`; files `{T2:['inbox/store.ts'], T3:['plugins/workflow/hooks/work/inbox/store.ts']}` → start `[T2]`, heldBack `[T3]`;
    "a step waits on its task's dependencies": `T1` (files a.ts), `T2 depends on: T1` with steps `T2.1` (b.ts) and `T2.2 depends on: T2.1` (c.ts) → start `[T1]`, waiting `[T2.1, T2.2]`;
    "steps of a ready task start together": `[x] T1`, `T2 depends on: T1` with `[x] T2.1`, `T2.2 depends on: T2.1` (x.ts), `T2.3 depends on: T2.1` (y.ts) → start `[T2.2, T2.3]`;
    "a running unit is skipped and blocks its files": ready `T2` (a.ts), `T3` (a.ts), `T4` (b.ts); running `{'T2'}` → start `[T4]`, heldBack `[T3]`;
    "a unit without files runs alone": ready `T2` (none), `T3` (b.ts) → start `[T2]`, heldBack `[T3]`; ready `T2` (b.ts), `T3` (none) → start `[T2]`, heldBack `[T3]`; ready `T2` (none), `T5` (z.ts), running `{'T5'}` → start `[]`, heldBack `[T2]`;
    "ticked units and Review are never listed": `[x] T1`, `[ ] Review` → all three `[]`;
    "only picks units, and a task's ID picks its steps": the "steps of a ready task" plan plus ready `T3` (z.ts); only `['T2']` → start `[T2.2, T2.3]`; only `['T3']` → start `[T3]`;
    "an unknown dependency does not block": `T2 depends on: T9` (no T9 in the plan; a.ts) → start `[T2]`;
    overlaps: `('inbox/store.ts','inbox/store.ts')` → true; `('inbox/store.ts','plugins/workflow/hooks/work/inbox/store.ts')` → true;
    `('register.tsx','inbox/register.tsx')` → true; `('inbox/store.ts','inbox/questions.ts')` → false;
    `('gate/','plugins/workflow/hooks/work/gate/tool.ts')` → true; `('gate','gateway/tool.ts')` → false;
    `('plugins/rules/agents/*.md','plugins/rules/agents/reviewer.md')` → true; `('agents/*.md','agents/reviewer.ts')` → false;
    `('./a.ts','a.ts')` → true; `('a/b.ts','b.ts/a')` → false;
    done when: `claude plugin test plugins/workflow` passes, `tests/tasks-waves.test.ts` included
  - [x] **T8.3 — Brief builder** — tier: junior; files: `hooks/work/tasks/brief.ts`, `hooks/work/tests/tasks-brief.test.ts`;
    copy: `TIER_BY_AGENT` in `hooks/work/runs.ts` (this is its inverse); `prose` from
    `../plan`; the test file as in T8.1; adds, each export with a one-line doc comment:
    `export type BriefInput = { planPath: string; worktree: string; branch: string | null; unit: PlanTask; parent: PlanTask | null; notes: string | null }`;
    `agentFor(tier: Tier): string`: `junior` → `'workflow:junior-implementer'`, `standard` →
    `'workflow:implementer'`, `senior` → `'workflow:senior-implementer'`.
    `descriptionFor(unit)`: the title; `unit.id` when the title is empty; a title longer
    than 50 characters becomes `title.slice(0, 49).trimEnd() + '…'`.
    `branchOf(text)`: group 1 of `/^\*\*Branch:\*\*\s*(\S+)/m` on `prose(text)`, else null.
    `briefFor(input)`: these lines joined with `\n`, with no trailing newline:
    ``Build <id> of the plan <planPath>.``, `''`, ``**Branch:** <branch>`` (left out
    when `branch` is null), ``**Worktree:** <worktree>``, ``**Plan:** <planPath>``,
    ``**Task:** <id> — <title>``, ``**Part of:** <parent.id> — <parent.title>`` (only
    for a step), `''`, then ``Read the plan's Goal, Approach and Rules check, then the line of <id>. Build only <id>, in the worktree above. Leave plan.md alone: the lead verifies the work and ticks it.``
    For a step, replace ``the line of <id>`` with ``the lines of <parent.id> and <id>``.
    When `notes` is non-empty, add `''` and ``**From earlier units:** <notes>``. The
    unit ID must be the first `T`-ID in the text, because `runStarted` labels the run by
    the first one. Tests:
    "agents by tier": the three pairs above;
    "description": title `'Parse the plan'` → `'Parse the plan'`; title `''`, id `'T3'` → `'T3'`; `'a'.repeat(60)` → `'a'.repeat(49) + '…'`;
    "branch": `"# P\n\n**Branch:** feat/20/24-task-waves\n"` → `'feat/20/24-task-waves'`; `"# P"` → null; ``"```\n**Branch:** x\n```"`` → null;
    "a task's brief": `{ planPath: '/w/docs/plans/p/plan.md', worktree: '/w', branch: 'feat/x', unit: T2 'Show the wave', parent: null, notes: null }` →
    ``"Build T2 of the plan /w/docs/plans/p/plan.md.\n\n**Branch:** feat/x\n**Worktree:** /w\n**Plan:** /w/docs/plans/p/plan.md\n**Task:** T2 — Show the wave\n\nRead the plan's Goal, Approach and Rules check, then the line of T2. Build only T2, in the worktree above. Leave plan.md alone: the lead verifies the work and ticks it."``;
    "a step's brief with notes and no branch": unit T1.2 'Parser', parent T1 'Parse', branch null, notes ``"`readTasks` is now `taskLines`."`` →
    ``"Build T1.2 of the plan /w/docs/plans/p/plan.md.\n\n**Worktree:** /w\n**Plan:** /w/docs/plans/p/plan.md\n**Task:** T1.2 — Parser\n**Part of:** T1 — Parse\n\nRead the plan's Goal, Approach and Rules check, then the lines of T1 and T1.2. Build only T1.2, in the worktree above. Leave plan.md alone: the lead verifies the work and ticks it.\n\n**From earlier units:** `readTasks` is now `taskLines`."``;
    done when: `claude plugin test plugins/workflow` passes, `tests/tasks-brief.test.ts` included
  - [x] **T8.4 — Tick one line** — tier: junior; files: `hooks/work/tasks/tick.ts`, `hooks/work/tests/tasks-tick.test.ts`;
    copy: the fence rule of `FENCED` in `hooks/work/plan.ts`; the split, edit one line and
    join pattern of `settleInFile` in `hooks/work/inbox/store.ts`; the test file as in
    T8.1; adds, each export with a one-line doc comment:
    `export type TickResult = { kind: 'ticked'; text: string } | { kind: 'already' } | { kind: 'missing' } | { kind: 'open-steps'; steps: string[] }`;
    `tickTask(text, id)`. Split `text` on `\n` and walk the lines, tracking
    fences: outside a fence, a line matching ``/^ {0,3}(`{3,}|~{3,})/`` opens one with that
    run. Inside a fence, a line matching ``/^ {0,3}(`{3,}|~{3,})\s*$/`` whose run is the
    same character and at least as long closes it. Lines inside a fence are skipped. The
    target is the first line outside a fence matching
    `new RegExp('^(\\s*)- \\[([ xX])\\] \\*\\*' + escaped(id) + '(?=\\*\\*|\\s|[—–-])')`,
    where `escaped` is `id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')`. Results: no such line →
    `{ kind: 'missing' }`; mark `x` or `X` → `{ kind: 'already' }`; when
    `parsePlan('', text).tasks` has steps with `parent === id` that are not done →
    `{ kind: 'open-steps', steps: <their IDs in plan order> }`. Otherwise replace the first
    `- [ ]` on that line with `- [x]` and return `{ kind: 'ticked', text: lines.join('\n') }`;
    every other byte stays as it was. Tests, with
    BASE = `"## Tasks\n\n- [ ] **T1 — Parse** — done when: x\n  - [x] **T1.1 — Lexer**\n  - [ ] **T1.2 — Parser**\n- [ ] **T10 — Ten**\n- [X] **T2 — Done already**\n- [ ] **Review** — passes"`:
    "a step is ticked in place": `(BASE, 'T1.2')` → ticked, BASE with `  - [ ] **T1.2` changed to `  - [x] **T1.2`;
    "a task with open steps is refused": `(BASE, 'T1')` → `{ kind: 'open-steps', steps: ['T1.2'] }`;
    "T1 never touches T1.x or T10": `(BASE with T1.2 ticked, 'T1')` → ticked, only the `T1 — Parse` line changed;
    `(BASE, 'T10')` → ticked, only the T10 line changed; `(BASE, 'T2')` → already; `(BASE, 'T9')` → missing; `(BASE, 'Review')` → ticked, only the Review line changed;
    "a fenced example is left alone": ``"```markdown\n- [ ] **T3 — example**\n```\n\n- [ ] **T3 — real**"`` → ticked, only the last line changed; the same with `~~~` fences → the same;
    done when: `claude plugin test plugins/workflow` passes, `tests/tasks-tick.test.ts` included
  - [ ] **T8.5 — Live check: where a plugin-spawned agent's report goes** — tier: senior; files: none in the repository (a throwaway mod under the session scratchpad) (reason: an engine behaviour the types leave open: `$.agent.spawn` runs "the Agent tool in the background under this call's origin" and answers with the subagent's `turn.complete`, but whether the report also reaches the main conversation is not stated; checked in a live session by the lead);
    in a live session, call `$.agent.spawn({ prompt, description, subagentType: 'workflow:junior-implementer' })`
    from a plugin tool's `tool.run` handler in the main conversation, and find out:
    (a) whether the agent's final report reaches the main conversation the way an Agent
    tool `run_in_background` report does, and when (during the turn, or as the next turn);
    (b) whether the workflow mod's `agent.report` hook sees it, so `runEnded` marks the
    run; (c) whether the lead can wait on it or read it by agent ID; (d) what a spawn
    returns when `$.agent.limits()` says `isBackgroundEnabled: false`, or when the
    `concurrent` limit is reached. If (a) is no, design the fallback T8.6 builds: the
    workflow mod's `turn.complete` (or `agent.report`) hook passes on each report of an agent that `run_tasks`
    started with `$.prompt.submit` (as the wake in `hooks/work/watch/watcher.ts` does),
    keyed by the IDs `run_tasks` keeps. Done when: the report answers (a) to (d) with
    transcript evidence and the fallback if one is needed. The lead writes this under
    `## Deviations`
  - [x] **T8.6 — Plan check, the tools and the wiring** — tier: standard; depends on: T8.1, T8.2, T8.3, T8.4, T8.5; files: `hooks/work/tasks/check.ts`, `hooks/work/tests/tasks-check.test.ts`, `hooks/work/tasks/tool.ts`, `hooks/work/register.tsx`, `hooks/work/inbox/store.ts`, `hooks/work/view/tasks.tsx`, `hooks/work/tests/fixtures.ts`, `hooks/work/tests/tasks-tool.test.tsx`;
    First `tasks/check.ts` (the plan check): copy `openQuestions` in `hooks/work/plan.ts` for shape, use `taskBlocks` from `./files`;
    its tests in `tests/tasks-check.test.ts` as in T8.1. It adds `const MISSING_BRANCH = "a **Branch:** line naming the plan's branch"`,
    `const MISSING_TASKS = 'task lines such as - [ ] **T1 — <title>** — done when: <check>'`;
    `checkPlan(text)` returns, in this order: `MISSING_BRANCH` when `prose(text)` has no
    line matching `/^\*\*Branch:\*\*\s*\S/m`; `MISSING_TASKS` when no key of
    `taskBlocks(text)` matches `/^T\d+(\.\d+)*$/`; otherwise, when some such block does not
    match `/\bdone[ -]when\b/i`, `'a done when on ' + <those IDs in plan order>.join(', ')`.
    The `Review` line is never checked. Tests, with
    VALID = ``"# P\n\n**Branch:** feat/x\n\n## Tasks\n\n- [ ] **T1 — A** — tier: junior; files: `a.ts`; done when: tests pass\n- [ ] **T2 — B** — done when: x\n  - [ ] **T2.1 — B1** — files: `b.ts`;\n    done when: y\n- [ ] **Review** — `workflow:review` passes"``:
    "a complete plan passes": VALID → `[]`;
    "no Branch line": VALID without its Branch line → `[MISSING_BRANCH]`; a Branch line only inside a ```` ``` ```` fence → `[MISSING_BRANCH]`;
    "no task lines": `"# P\n\n**Branch:** feat/x\n\n## Tasks\n\nNone yet.\n- [ ] **Review** — passes"` → `[MISSING_TASKS]`;
    "tasks without a done-when": VALID with `; done when: tests pass` cut from T1 and the `    done when: y` line removed → `['a done when on T1, T2.1']`;
    "everything missing is listed in order": that last plan without its Branch line → `[MISSING_BRANCH, 'a done when on T1, T2.1']`.
    Then the tools: copy `registerInboxTools` and `registerInboxHooks` in `hooks/work/inbox/register.tsx`
    (registration, `reply`, `.catch` that denies), the `ASK_SCHEMA` shape in
    `inbox/questions.ts`, `findPlan` and `checkoutAt` for the worktree path, and
    `tests/tool-results.test.tsx` for the tests. Build:
    `tasks/tool.ts` exports `RUN_TASKS_SCHEMA` (`plan`: path of the plan.md, absolute or
    relative to `$.session.cwd()`; `worktree`: absolute, used when `plan` is left out;
    `tasks`: string array, only these units or the steps of these tasks; `notes`: string
    added to every brief), `TASK_DONE_SCHEMA` (`task` required, plus `plan` and
    `worktree`), `registerTaskTools($)` and `registerTaskHooks(on)` (tools `run_tasks` and
    `task_done`, i.e. `mcp__workflow__run_tasks` and `mcp__workflow__task_done`), and
    `checkWrittenPlan($, e, result)`.
    Resolving the plan: from `plan`, the worktree is the part before `/docs/plans/`; from
    `worktree`, run `refreshLocal` when `checkoutAt` misses (as `ask_user` does), then use
    `findPlan`. With neither, deny `run_tasks needs plan (the plan.md path) or worktree.`
    `run_tasks`: deny `Background agents are off in this session; launch the implementers with the Agent tool.`
    when `(await $.agent.limits()).isBackgroundEnabled` is false. Otherwise build `files`
    from `taskBlocks` + `filesOf`, and `running` from `board.runs` that are `running` with
    `checkout === worktree` (the ID is the label's first word). Call `pickWave`. For each
    `start` unit, run `$.agent.spawn({ prompt: briefFor(…), description: descriptionFor(unit), subagentType: agentFor(unit.tier) })`
    with no `cwd`; the mod's own `agent.spawn` hook calls `runStarted`. Reply in this
    shape, leaving out empty lines: `Started from <planPath>:`, then
    `- <id> <title>: <agent>, agent <agentId>` per unit;
    `Held back (files overlap a unit being built): <ids>`;
    `Waiting on dependencies: <id> (after <waitsFor ids>), …`;
    `Not started: <id>: <deny reason>`; and last, `Their reports arrive as background agents' reports do. Verify each unit, tick it with task_done, then call run_tasks again for the next wave.`
    That last sentence follows T8.5's finding; build T8.5's fallback here if it needs one.
    When nothing started, the reply opens `Nothing to start in <planPath>.` instead. When
    every unit is done, the whole reply is `Every unit of <planPath> is ticked. Verify the tasks whose steps are all ticked, then run the review.`
    `task_done`: through `change` in `inbox/store.ts` (add `export` to it and change
    nothing else), apply `tickTask`. `ticked` → `Ticked <id>.`, plus
    ` Every step of <parent> is ticked: verify <parent>'s done-when, then tick it with task_done.`
    when that was a step's last open sibling. `already` → `<id> was already ticked.`
    `missing` → deny `No task <id> in <planPath>.` `open-steps` → deny
    `<id> has unticked steps: <ids>. Tick them first.`
    `checkWrittenPlan`: when `e.tool` is `Write` or `Edit`, `e.file_path` matches
    `/\/docs\/plans\/[^/]+\/plan\.md$/` and `result` is neither a deny nor `isError`, check
    `e.content` for Write and the re-read file for Edit with `checkPlan`. When something is
    missing, return `result` with
    `The plan <path> is missing: <items joined with '; '>. The /work sidebar and run_tasks read these.`
    appended to its `context`; otherwise return `result` unchanged.
    `register.tsx`: `await registerTaskTools($).catch(ignore)` in `session.start` next to
    `registerInboxTools`; `registerTaskHooks(on)` next to `registerInboxHooks(on)`; and the
    existing `tool.call` hook returns `checkWrittenPlan($, e, result)`.
    `view/tasks.tsx`: import `waitsFor` from `../tasks/waves` and delete its local copy.
    `tests/fixtures.ts`: `Trace` gains
    `spawns: { subagentType: string; description: string; prompt: string }[]`; the fake
    `agent.spawn` answers `agentId: 'a' + <spawn count>` (the first is still `a1`), or
    `{ deny }` when the new `Host.spawnDeny?: string` is set; the new `on('agent.limits')`
    answers `{ concurrent: 20, depth: 3, isBackgroundEnabled: !host.isBackgroundOff }`
    (new `Host.isBackgroundOff?: boolean`). Seed plans through `files` (and also `plans`
    for the worktree path), so that `fs.stat` versions work.
    Tests in `tests/tasks-tool.test.tsx`: a plan with `[x] T1`, junior
    `T2 depends on: T1` (``files: `a.ts` ``), senior `T3` (``files: `src/a.ts` ``), and `T4`
    with step `T4.1` (``files: `c.ts` ``) → two spawns, T2 as `workflow:junior-implementer`
    and T4.1 as `workflow:implementer`, each prompt equal to `briefFor` of that unit, T3
    held back, and the reply naming `agent a1` and `agent a2`. A second call while both run
    starts nothing and still holds T3 back. `worktree` instead of `plan` gives the same
    result. Neither one → the deny. `spawnDeny` → a `Not started` line.
    `isBackgroundOff` → the deny. `task_done` T2 → only T2's line ticked in
    `trace.files`; T4 → refused for T4.1; T4.1 → the "Every step of T4" reply; T9 →
    refused; T2 again → already. A Write of a plan with no Branch line and no done-whens →
    `context` holds the missing-items note. A complete plan, or a write outside
    `docs/plans/*/plan.md` → no note. An Edit → the note from the file as stored. Existing
    tests stay green.
    done when: `claude plugin test plugins/workflow` passes, `tests/tasks-check.test.ts` and `tests/tasks-tool.test.tsx` included
  - [x] **T8.7 — Skills and README** — tier: standard; depends on: T8.5; files: `skills/implement/SKILL.md`, `skills/plan/SKILL.md`, `README.md` (repository root);
    copy: the "**With the `/work` mod** (the `mcp__workflow__report_findings` tool exists)"
    paragraph in `skills/review/SKILL.md`. Implement, "Run each wave": with the mod
    (`mcp__workflow__run_tasks` exists), step 1 is one `run_tasks` call with the plan path
    and `notes` for what earlier units changed, which starts the wave and returns the agent
    IDs. Without the mod, launch with the Agent tool as today. Step 5 ticks with
    `mcp__workflow__task_done`, first the unit and then, after verifying, its task.
    "Plan the waves" stays as the rule the tool applies; how reports arrive follows T8.5.
    Plan skill, under "Writing tasks": saving `plan.md` with the mod answers with what is
    missing (Branch line, task lines, done-whens); fix those before asking for approval.
    Keep `tier:` and `depends on:` on a task's first line. README: one paragraph beside
    the `ask_user` one on `run_tasks` and `task_done`, and one sentence on the plan
    check. done when: the three texts say this, and `claude plugin validate plugins/workflow` passes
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

- PR 3 steps (planner, merged 2026-12-10), approach decisions that differ from the tasks
  as first written: gate rows gain optional `rule`, `file` and `line`, and a gate the old
  skill wrote verifies its rows through `verdicts`. Plan gates pass `findings` on open and
  verify. A `fail` row starts `fixed` (`incorporated` on plans), and only MANUAL and NOT
  CHECKED rows start `needs-decision`. `deferred` and `rejected` rows keep
  `verification: null` and count as settled at close. The reviewer note needs no code
  (`decidedNote` already lists only the worktree's own `decisions.json`), so T6 only tests
  it. Similarity uses review decisions only, since gate rows are keyed by row ID. YOLO
  answers stay out of the store, which keeps the last 500 decisions per repository.
- Needs you duplication (decided under YOLO; the Needs you tab was unavailable to the
  user): a manual review result that an open gate already holds as a row is left off the
  tab, so the person answers it once, on the gate row (T5.8).
- PR 3 review gate: gate rows also record the `status` of their finding (`fail`, `manual`
  or `not-checked`; `null` on gates an older skill wrote), so `verify` can tell a manual
  rule reported again (never keeps a decided row open) from a failure or an unchecked
  rule (keeps it open). `decide` settles a `needs-decision` row only once decisions.json
  holds the person's answer or a YOLO answer; the person's own answer is the reason when
  none is given. `open` refuses over an open gate; only `open` and `verify` stamp head
  and fingerprint, and `close` of a code gate needs the worktree unchanged since `verify`.
  The gate tool and `report_findings` refuse a worktree of another repository.
- PR 3 review gate, last round (decided under YOLO after the gate closed blocked, as the
  user chose for PR 2: one last round, then ship). Gate answers are kept in the mod's
  `$.store` (`workflow:gate-answers:<repo>`), written only by the Needs you pane; `decide`
  trusts nothing else. Every `gate.json` the tool writes has its SHA-256 kept in
  `$.store` (`workflow:gate:<repo>`); a `gate.json` without a matching digest is refused
  by every action but `open` (which starts a fresh ledger) and gives no Needs you rows.
  So T5's compatibility line now holds for the sidebar only: a gate the old skill wrote
  is refused by the tool until opened again. Every gate action needs the /work board to
  list the worktree (it refreshes once on demand). Finding text, prompts and details are
  made one line (`one-line.ts`).
- PR 4 steps (planner, 2026-12-11), where T7.1–T7.11 differ from T7 as first written and
  from the earlier draft:
  - Tree stamp: the user's 2026-12-10 decision (entry "T5, T7" above) was not built in T5.
    T7.2 builds it: `open` and `verify` write `tree` into `gate.json`, `git write-tree` from a
    temporary index (`git read-tree -m --index-output=<git dir>/workflow-gate.index HEAD`,
    which keeps the real index's stat data, then `git add -A` and `git write-tree` under
    `GIT_INDEX_FILE`, `.tasks/` left out), null when git fails. The tree lives in `gate.json`,
    so the digest the mod keeps covers it. Gate freshness, which the sidebar, Ready to ship and
    `open_pr` all read, also counts as current when the worktree is clean and `HEAD^{tree}`
    equals `tree`.
  - Questions live under `.tasks/`, so there is no `QUESTION_PATHS`: the dirty check and the
    tree use the fingerprint's `.tasks/` exclude (`FINGERPRINT_PATHS`).
  - `open_pr` trusts only a gate whose `gate.json` digest matches the one in the mod's store,
    read live; a hand-written or edited gate counts as no gate. #33 lists what an agent can
    still game in its own review; T7 does not solve it.
  - Grants: `open_pr` asks the engine about a shortened Bash line
    (`cd '<worktree>' && gh pr create --base '<base>' --head '<branch>'`, or `tea pulls create`)
    with `$.tool.check`, and allows without an ask only when forge's reason names a session
    `open-pr` grant on that branch. A `once` grant, or a settings rule allowing
    `gh pr create`, still asks. The query has no `tool_use_id`, so forge records no use and
    keeps a `once` grant. A session `open-pr` grant also covers the push `open_pr` makes.
  - Untrusted text: every field of the input, every gate row and review tool text the body
    quotes, and every forge message in a refusal goes through `safeLine`. It drops control,
    zero-width and bidi characters, makes the text one line and writes `<!--` as text. So
    agent text cannot add a heading, a section or a closing line, or hide the rest of the
    rendered body. Commands are argv, never a shell line. Agent values go in as
    `--flag=value`, the gh body on stdin (`--body-file=-`) and the tea body as one
    `--description=` argument. `base` must be a plain branch name. gh gets `--repo`, and tea
    gets `--login` and `--repo`, so neither CLI guesses the repository.
  - What the person approves is what opens: `tool.check` keeps a snapshot of head, base,
    title, body and draft under the call's `tool_use_id`; `tool.run` builds it again and opens
    nothing when it differs or is missing.
  - `open_pr` refuses a call from an implementer, in line with the T4 limits.
  - Ready to ship offers "Push and open the PR · Not yet" once the reviewed work is
    committed. Its key includes HEAD, so it shows again after a commit.
  - The code-line count also leaves out `*.stderr` snapshots (pr-size rule).
- PR 4 planner questions (decided under YOLO; the Needs you tab is broken for the user):
  a session or branch `open-pr` grant also covers the push `open_pr` makes, since a pull
  request cannot be opened without it; `open_pr` refuses implementers only, so a
  coordinator running as a subagent may still open the pull request.
- T7.2: the reviewed tree is written with `git add -A -- .` and then
  `git rm -r -q --cached --ignore-unmatch -- .tasks` under `GIT_INDEX_FILE`, not with an
  `':(exclude).tasks/'` pathspec: git exits 1 on that pathspec whenever `info/exclude`
  lists `.tasks/` (the normal state), so the tree would always have been null. Checked by
  hand on a real repository: the tree equals `HEAD^{tree}` after committing the work.
- T7.3: `worktree` is taken verbatim (trailing slashes stripped), not through `safeLine`,
  which would rewrite a path into a different directory; a relative path or one with a
  control character is refused instead. T7.7: `grantQuery` refuses control characters
  as well as `'`, so forge's shell reader cannot be shown a different command.
- T7, from the review gate (security): `open_pr` pushes the approved commit, not HEAD,
  as `git push -- origin <sha>:refs/heads/<branch>`, then sets the upstream with
  `git branch --set-upstream-to` (`-u` sets none for a SHA source) and reports a failure
  there. It refuses a head branch that is not a plain branch name, a push URL (any of
  `get-url --push --all`) outside origin's repository, and closing keywords in the
  agent's text, deferred gate rows or failed-tool text. Body text is escaped against
  HTML and block Markdown. The ask names the repository, the snapshot holds the origin
  and the exact argv and stdin, and a session grant must name the same repository.
  Agent-written git config and hooks running in the push are deferred to #33.
- **T8 split into steps (PR 5).** T8 was one senior task; it now has seven steps under
  the junior rule: four junior steps (T8.1–T8.4) that depend on nothing and ran as one
  wave, the live check T8.5, and two standard steps. The plan check, first drafted as
  its own junior step, moved into T8.6, because a junior step may depend only on a
  contract step and the check needs `taskBlocks`. `prose` was already exported, so no
  step adds that export.
- **T8.1 and T8.2 cautious paths (PR 5).** Two cases the steps left open could have let
  two units edit one file at once, so both now hold work back instead. In `filesOf`, the
  items of a `{a, b}` group are trimmed and empty ones dropped (`hooks/{a, b}.ts` used to
  give `hooks/ b.ts`). In `overlaps`, a path is cut at its first `**` segment and read
  as that directory: segment-by-segment matching missed `hooks/**/x.ts` against
  `hooks/a/b/x.ts`. A running ID the plan does not list, and a path that is only `.`,
  clash with everything, which is also the cautious reading.
- **T8.6 tests and the test engine (PR 5).** In `claude plugin test`, a spawn a mod
  starts with `$.agent.spawn` comes back without an `agentId` (only core sets one), and
  the mod's own `agent.spawn` hook sees the Agent tool's snake_case input
  (`subagent_type`) instead of `AgentSpawnInput`, so it throws and is skipped. The tests
  therefore check the spawns on the fixture's trace and the reply text through
  `waveLines`. Whether a live spawn returns its `agentId` and reaches `runStarted` is part
  of T8.5. `registerTaskTools` reports a failed registration with `registrationFailed` (a
  toast), not `.catch(ignore)` (GENERAL-2).
- **`run_tasks` keeps its own record of started units (PR 5, review gate).** The Tasks
  tab's runs alone can't tell `run_tasks` what it started: a live spawn may come back
  without an agent ID, and two calls in one message would each read the same state. So
  `tasks/started.ts` records each unit before its spawn is awaited, `run_tasks` calls
  run one at a time, and the record counts as running beside the tab's runs. An entry is
  dropped when its agent reports (by ID), when `task_done` ticks it, when the plan shows
  it ticked (also by hand), or when its spawn is refused. An explicit `tasks: [id]`
  restarts a recorded unit, which is how the lead relaunches one whose agent failed.
  A spawn without an agent ID counts as started, shown as `agent (no ID given)`.
- **Plan paths are confined (PR 5, review gate).** `run_tasks` and `task_done` take a
  `plan` path only when, with `.` and `..` collapsed and links resolved, it is
  `<known worktree>/docs/plans/<slug>/plan.md`. `inbox/store.ts`'s `fileFor` has the same
  text-only check without link resolution; that predates this change and is noted on
  #33.
- **T8.5 moves to #42 (PR 5, the user's call).** PR 5 ships without the live check; the
  tests cover a second `run_tasks` call after its own spawns instead. The live check of
  where a plugin-spawned agent's report goes becomes part of #42's work-item flow.
- **Five gate findings go to a stacked follow-up PR (PR 5, two-round limit).** After two
  fix rounds the last verify found: a check-then-use window on the plan path (deny a
  missing plan, read and write the checked real path and stat it again, skip linked
  `docs/plans` entries in `findPlan`); a missing-file test that matches `ENOENT`
  anywhere in the message instead of ` failed: ENOENT` at its end; a test rebuilding
  `STUCK` and `descriptions()`; and a test name that claims more than it covers. The
  follow-up PR stacks on PR 5.
- **The plan path race, as far as `$.fs` can close it (follow-up PR).** `run_tasks` and
  `task_done` refuse a plan that is absent or gone (`<path> does not exist.`), read and
  write the real path they checked rather than the name given, and stat that path again
  after the read: a different real path refuses the call before anything is started or
  written. `change()` takes an async edit and an optional guard asked before every write,
  the retry after a failed write included; `task_done` passes the same stat as its
  guard, and other callers write as before. A retry the guard refuses or fails rejects
  with the failed write's error and why, since that write may have left the file part
  written. The path checks live in `tasks/target.ts`.
  Looking up the plan by worktree checks that `docs/plans` is the worktree's own before
  listing it and again after; each candidate goes through the same check before it is
  read. A refused candidate is skipped, and its refusal is the answer only when no other
  plan names the branch. A candidate whose check or read fails with an error is passed
  over without a refusal, as before and as the sidebar does, so a broken newer plan
  cannot block an older one; none of its text is used. The sidebar's `findPlan` reads
  as before. Not closed, because
  `$.fs` cannot open a file without following links or read through a held handle:
  a link anywhere on the path, plan.md itself included, swapped in only for the read
  and back out before the second stat; a folder swapped between the last guard and the
  write when the file there has the same version; hard links. The same window lets
  `findPlan`'s `$.fs.list` list an outside folder, whose entry names can come back in a
  candidate's refusal (names only: candidates are read through the check). ENOENT is
  matched by the ` failed: ENOENT` suffix, since `$.fs` rejections carry no error code.
