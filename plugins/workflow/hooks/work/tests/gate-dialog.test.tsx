import { expect, test } from 'claude-code/testing'

import { gateAnswersKey } from '../decisions'
import { gateDigestsKey } from '../gate/digest'
import { host as gateFlowHost, gate, stored } from './gate-flow-kit'
import { keptGate } from './gate-kit'
import { RECORDS } from './remembered-kit'
import { sha256, startSession } from './session-kit'
import { BRANCH, fakeHost, NO_FORGE, ROOT, TREE } from './fixtures'
import type { Reply, TestEngine, TestOn, Trace } from './fixtures'

const GATE = `${RECORDS}/gate.json`
const ROW = { id: 'F2', finding: 'retry path has no test', disposition: 'needs-decision', verification: null }
const ASKED = 'Gate row F2 in feat/42-tz ("retry path has no test"): fix, defer or reject?'

function gateText(finding: string): string {
  return JSON.stringify({ version: 1, kind: 'code', head: 'abc', fingerprint: 'f', at: '2026-12-10T16:55:00Z', state: 'ledger', rows: [{ ...ROW, finding }] })
}

/** A session whose gate holds one row waiting on the person; the dialog answers what `answered` says. */
async function open($: TestEngine, on: TestOn, answered: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const text = gateText(ROW.finding)
  const trace = gateFlowHost(on, { [GATE]: text }, { store: await keptGate(text), ...extra })

  on('tool.run', { tool: 'AskUserQuestion' }, () => ({ result: answered }))
  await startSession($)

  return trace
}

function dialog($: TestEngine, question: string, extra: Record<string, unknown> = {}, agentId?: string) {
  const questions = [{ question, header: 'Gate row', options: [], multiSelect: false }]

  return $.tool.call({ tool: 'AskUserQuestion', questions, ...extra, ...(agentId === undefined ? {} : { agentId }) })
}

function rowOf(trace: Trace) {
  return stored(trace)?.rows.find(row => row.id === 'F2')
}

async function decide($: TestEngine) {
  return gate($, { action: 'decide', row: 'F2', disposition: 'deferred' })
}

test('answered, decide accepts the row', async ($, on) => {
  const trace = await open($, on, { answers: { [ASKED]: 'defer' } })

  await dialog($, ASKED)
  await decide($)

  expect(rowOf(trace)).toMatchObject({ disposition: 'deferred', reason: "The user's answer: defer" })
})

test('a colon after the branch is not read as part of it', async ($, on) => {
  const asked = 'Gate row F2 in feat/42-tz: "retry path has no test". Fix, defer or reject?'
  const trace = await open($, on, { answers: { [asked]: 'defer' } })

  await dialog($, asked)
  await decide($)

  expect(rowOf(trace)?.disposition).toBe('deferred')
})

test('dismissed, the row still waits', async ($, on) => {
  const trace = await open($, on, { answers: {} })

  await dialog($, ASKED)

  expect((await decide($)).text).toMatch(/needs-decision|answer/i)
  expect(rowOf(trace)?.disposition).toBe('needs-decision')
})

test('an input that already held answers does not settle the row', async ($, on) => {
  const trace = await open($, on, { answers: { [ASKED]: 'defer' } })

  await dialog($, ASKED, { answers: { [ASKED]: 'defer' } })
  await decide($)

  expect(rowOf(trace)?.disposition).toBe('needs-decision')
})

test("a subagent's call does not settle the row", async ($, on) => {
  const trace = await open($, on, { answers: { [ASKED]: 'defer' } })

  await dialog($, ASKED, {}, 'agent-1')
  await decide($)

  expect(rowOf(trace)?.disposition).toBe('needs-decision')
})

test('a row of another branch is left alone', async ($, on) => {
  const other = 'Gate row F2 in other/branch ("retry path has no test"): fix, defer or reject?'
  const trace = await open($, on, { answers: { [other]: 'defer' } })

  await dialog($, other)
  await decide($)

  expect(rowOf(trace)?.disposition).toBe('needs-decision')
})

test('a dialog that resolved on its own after an idle time settles nothing', async ($, on) => {
  const trace = await open($, on, { answers: { [ASKED]: 'defer' }, afkTimeoutMs: 60_000 })

  await dialog($, ASKED)
  await decide($)

  expect(rowOf(trace)?.disposition).toBe('needs-decision')
})

test('a question that names the row but not its finding leaves the row waiting and says so', async ($, on) => {
  const asked = 'Gate row F2 in feat/42-tz: continue?'
  const trace = await open($, on, { answers: { [asked]: 'defer' } })

  await dialog($, asked)
  await decide($)

  expect(rowOf(trace)?.disposition).toBe('needs-decision')
  expect(trace.toasts).toEqual(["Gate row F2 of feat/42-tz stays unanswered: the dialog question does not quote the row's finding word for word. Answer it on the Needs you tab."])
})

test('a settle that fails shows its toast and the dialog still answers', async ($, on) => {
  const answered = { answers: { [ASKED]: 'defer' } }
  const trace = await open($, on, answered, { racedStore: { key: gateAnswersKey(ROOT), value: null, times: 3 } })
  const reply = await dialog($, ASKED)

  expect(reply.result).toEqual(answered)
  expect(trace.toasts).toHaveLength(1)
  expect(trace.toasts[0]).toContain('Gate row F2 of feat/42-tz stays unanswered')
  expect(rowOf(trace)?.disposition).toBe('needs-decision')
})

const PARENT = '/work'
const LIB = '/work/lib'
const RECORDS_LIB = `${LIB}/.tasks/feat+42-tz`
const IN_APP: Record<string, Reply> = {
  'git worktree list --porcelain': { stdout: [`worktree ${ROOT}`, 'HEAD a0', 'branch refs/heads/main', '', `worktree ${TREE}`, 'HEAD b2', `branch refs/heads/${BRANCH}`, ''].join('\n') },
}
const IN_LIB: Record<string, Reply> = { 'git worktree list --porcelain': { stdout: [`worktree ${LIB}`, 'HEAD c3', `branch refs/heads/${BRANCH}`, ''].join('\n') } }

/** Two repositories, each with a worktree on the same branch and a gate row F2 on the findings given. */
async function twoRepos($: TestEngine, on: TestOn, appFinding: string, libFinding: string, answered: Record<string, unknown>): Promise<Trace> {
  const app = gateText(appFinding)
  const lib = gateText(libFinding)
  const trace = fakeHost(on, {
    cwd: PARENT,
    engineRepo: null,
    dirs: { [PARENT]: ['app', 'lib'] },
    gitDirs: [ROOT, LIB],
    commandsIn: { [ROOT]: IN_APP, [TREE]: IN_APP, [LIB]: IN_LIB },
    commands: NO_FORGE,
    heads: { [TREE]: 'abc', [LIB]: 'abc' },
    files: { [GATE]: app, [`${RECORDS_LIB}/gate.json`]: lib },
    store: {
      [gateDigestsKey(ROOT)]: { version: 1, gates: [{ key: 'gate.json', branch: BRANCH, digest: await sha256(app) }] },
      [gateDigestsKey(LIB)]: { version: 1, gates: [{ key: 'gate.json', branch: BRANCH, digest: await sha256(lib) }] },
    },
  })

  on('tool.run', { tool: 'AskUserQuestion' }, () => ({ result: answered }))
  await startSession($, PARENT)

  return trace
}

const keptIn = (trace: Trace, repo: string) => JSON.stringify(trace.store.get(gateAnswersKey(repo)) ?? null)

test('the same branch, row and finding in two repositories settles neither and says so', async ($, on) => {
  const trace = await twoRepos($, on, 'retry path has no test', 'retry path has no test', { answers: { [ASKED]: 'defer' } })

  await dialog($, ASKED)

  expect(keptIn(trace, ROOT)).not.toContain('defer')
  expect(keptIn(trace, LIB)).not.toContain('defer')
  expect(trace.toasts).toEqual(['Gate row F2 of feat/42-tz stays unanswered: the row exists in 2 repositories, so the answer could not be told apart. Answer it on the Needs you tab.'])
})

test('the same branch and row with different findings settles the one the question quotes', async ($, on) => {
  const trace = await twoRepos($, on, 'the parser drops a trailing newline', 'retry path has no test', { answers: { [ASKED]: 'defer' } })

  await dialog($, ASKED)

  expect(keptIn(trace, LIB)).toContain('defer')
  expect(keptIn(trace, ROOT)).not.toContain('defer')
  expect(trace.toasts).toEqual([])
})
