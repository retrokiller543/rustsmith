import { BRANCH, fakeHost, TREE, WORKTREE_COMMANDS, type Reply, type TestEngine, type TestOn } from './fixtures'
import { sha256 } from './session-kit'
import { keptGate } from './gate-kit'
import { RECORDS } from './remembered-kit'

export const GATE = `${RECORDS}/gate.json`
export const REVIEW = `${RECORDS}/review.json`
export const OPEN_PR = 'mcp__workflow__open_pr'
export const DEFERRED = 'GENERAL-18 src/a.ts retry path untested'
export const INPUT = {
  worktree: TREE,
  title: 'feat(workflow): open pull requests in one step',
  why: 'Pull request bodies were assembled by hand.',
  changes: ['`ship/` \u2014 the open_pr tool'],
  issues: { closes: ['#23'] },
  base: 'master',
}
export const ASK_BODY =
  '## What and why\nPull request bodies were assembled by hand.\n\n## Changes\n- `ship/` \u2014 the open_pr tool\n- Size: +10 -2 code lines in 1 file (not counting Markdown, docs, tests, snapshots and lockfiles)\n\n## Verification\n- Gate: pass \u2014 2 findings: 1 fixed, 1 deferred\n\n## Notes\n- Deferred F2: GENERAL-18 src/a.ts retry path untested \u2014 covered by #31\n\nCloses #23'

const ROW = { rule: null, file: null, line: null, status: null, verification: null }

/** A passing code gate the gate tool wrote for the test branch at `abc`, with the fields `changes` overrides. */
export async function gateFile(changes: Record<string, unknown> = {}): Promise<string> {
  return JSON.stringify({
    version: 1,
    kind: 'code',
    branch: BRANCH,
    head: 'abc',
    fingerprint: await sha256(''),
    tree: 't1',
    at: '2026-12-10T17:00:00Z',
    issue: null,
    state: 'pass',
    rows: [
      { ...ROW, id: 'F1', finding: 'error from flush() discarded', disposition: 'fixed', reason: 'propagated' },
      { ...ROW, id: 'F2', finding: DEFERRED, disposition: 'deferred', reason: 'covered by #31' },
    ],
    ...changes,
  })
}

/** A review of the test branch whose head equals the gate's, whose fingerprint is `fingerprint` (the gate's when left out), and that lists one tool that ran. */
export async function reviewFile(fingerprint?: string): Promise<string> {
  return JSON.stringify({
    version: 1,
    branch: BRANCH,
    head: 'abc',
    fingerprint: fingerprint ?? (await sha256('')),
    at: '2026-12-10T16:40:00Z',
    scope: 'working tree',
    verdict: 'clear',
    results: [],
    tools: [{ name: 'test', command: 'claude plugin test plugins/workflow', status: 'ran' }],
  })
}

/** What the base `tool.check` handler answers a Bash line, and the lines it was asked. */
export type Bash = { verdict: { decision: 'allow' | 'ask' | 'deny'; reason?: string; rule?: string }; asked: string[] }

/** What a test changes about the host: the `gate.json` text (the gate of `gateFile` when left out), whether the gate tool wrote it, and replies, heads and files over the defaults. */
export type Setup = {
  gate?: string
  isSealed?: boolean
  commands?: Record<string, Reply>
  heads?: Record<string, string>
  files?: Record<string, string>
}

/** A GitHub checkout of the test branch with a passing gate; the base `tool.check` answers a Bash line with `bash.verdict` and every other tool with `ask`. */
export async function openPrHost(on: TestOn, bash: Bash, setup: Setup = {}) {
  const calls: string[] = []
  const gate = setup.gate ?? (await gateFile())
  const commands: Record<string, Reply> = {
    ...WORKTREE_COMMANDS,
    'git remote get-url origin': { stdout: 'git@github.com:acme/app.git\n' },
    'git remote get-url --push --all origin': { stdout: 'git@github.com:acme/app.git\n' },
    'gh pr list': { stdout: '[]' },
    'git rev-parse --show-toplevel': { stdout: `${TREE}\n` },
    'git branch --show-current': { stdout: `${BRANCH}\n` },
    'git status --porcelain': { stdout: '' },
    'git diff HEAD --binary': { stdout: '' },
    'git ls-files --others': { stdout: '' },
    'git symbolic-ref refs/remotes/origin/HEAD': { stdout: 'refs/remotes/origin/master\n' },
    'git rev-parse --verify': { stdout: 'abc\n' },
    'git diff --numstat': { stdout: '10\t2\tsrc/a.ts\n3\t0\tREADME.md\n' },
    'git rev-list --count refs/remotes/origin/': { stdout: '2\n' },
    'git push': { stdout: '' },
    'git branch --set-upstream-to': { stdout: '' },
    'gh pr create': { stdout: 'https://github.com/acme/app/pull/7\n' },
    ...setup.commands,
  }
  const trace = fakeHost(
    on,
    {
      commands,
      heads: setup.heads ?? { [TREE]: 'abc' },
      files: { [GATE]: gate, ...setup.files },
      store: setup.isSealed === false ? {} : await keptGate(gate),
    },
    calls,
  )

  on('tool.check', (_, e) => {
    if (e.tool !== 'Bash') return { decision: 'ask' }

    bash.asked.push((e.input as { command: string }).command)

    return bash.verdict
  })

  return { trace, calls, commands }
}

export function check($: TestEngine, input: Record<string, unknown> = INPUT, agentId?: string) {
  return $.tool.check({ tool: OPEN_PR, input, ...(agentId === undefined ? {} : { agentId }) })
}

/** What forge's `describeGrant` words a session `open-pr` grant on the whole test repository. */
export const REPO_GRANT = 'forge grant G2: open-pr on github.com/acme/app, for this session'
