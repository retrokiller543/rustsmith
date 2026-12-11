import type { EngineInterface } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { gateFreshness, parseGate, readRecords } from '../records'
import { gateFile, reviewFile } from './open-pr-kit'
import { BRANCH, EXCLUDE, fakeHost, TREE, WORKTREE_COMMANDS, type Host, type TestEngine, type TestOn } from './fixtures'
import { sha256, startSession } from './session-kit'

const RECORDS = `${TREE}/.tasks/feat+42-tz`
const REVIEW = `${RECORDS}/review.json`
const GATE = `${RECORDS}/gate.json`
const INDEX = '/work/app/.git/worktrees/feat+42-tz/workflow-gate.index'
const READ_TREE = `git read-tree -m --index-output=${INDEX} HEAD`
const ADD = 'git add -A -- .'
const REMOVE = 'git rm -r -q --cached --ignore-unmatch -- .tasks'
const WRITE_TREE = 'git write-tree'

/** The commands of a gate test with the git plumbing `reviewedTree` needs; the object can be changed while the test runs. */
function commands(extra: Host['commands'] = {}): Host['commands'] {
  return {
    ...WORKTREE_COMMANDS,
    'git rev-parse --show-toplevel': { stdout: `${TREE}\n` },
    'git branch --show-current': { stdout: 'feat/42-tz\n' },
    'git diff HEAD --binary': { stdout: 'diff' },
    'git ls-files --others': { stdout: '' },
    'git rev-parse --path-format=absolute --git-path workflow-gate.index': { stdout: `${INDEX}\n` },
    'git read-tree': { stdout: '' },
    'git add -A': { stdout: '' },
    'git rm': { stdout: '' },
    [WRITE_TREE]: { stdout: 't1\n' },
    ...extra,
  }
}

function host(on: TestOn, files: Record<string, string>, replies: Host['commands'], calls: string[] = []) {
  return fakeHost(on, { commands: replies, heads: { [TREE]: 'abc' }, files: { [EXCLUDE]: '', ...files } }, calls)
}

async function gate($: TestEngine, action: string) {
  await $.tool.call({ tool: 'mcp__workflow__gate', action })
}

function stored(trace: { files: Map<string, string> }) {
  return parseGate(JSON.parse(trace.files.get(GATE) ?? 'null'))
}

test('open and verify stamp the reviewed tree', async ($, on) => {
  const calls: string[] = []
  const replies = commands()
  const trace = host(on, { [REVIEW]: await reviewFile(await sha256('diff')) }, replies, calls)

  await startSession($)
  await gate($, 'open')

  expect(stored(trace)?.tree).toBe('t1')
  expect(calls).toContain(READ_TREE)
  expect(calls).toContain(ADD)
  expect(calls).toContain(REMOVE)
  expect(trace.envs.get(ADD)).toEqual({ GIT_INDEX_FILE: INDEX })
  expect(trace.envs.get(REMOVE)).toEqual({ GIT_INDEX_FILE: INDEX })
  expect(trace.envs.get(WRITE_TREE)).toEqual({ GIT_INDEX_FILE: INDEX })

  replies[WRITE_TREE] = { stdout: 't9\n' }
  await gate($, 'fixing')

  expect(stored(trace)?.tree).toBe('t1')

  await gate($, 'verify')

  expect(stored(trace)?.tree).toBe('t9')
})

test('a tree git cannot write is left out', async ($, on) => {
  const trace = host(on, { [REVIEW]: await reviewFile(await sha256('diff')) }, commands({ [WRITE_TREE]: { exitCode: 1 } }))

  await startSession($)
  await gate($, 'open')

  expect(stored(trace)).not.toBeNull()
  expect(stored(trace)?.tree).toBeNull()
})

test('a gate written before trees still reads', () => {
  const old = parseGate({ version: 1, state: 'pass', head: 'a', fingerprint: 'f', at: 'then', kind: 'code', rows: [] })

  expect(old?.tree).toBeNull()
})

test('a committed reviewed tree keeps the gate current', async () => {
  const clean = await sha256('')
  const kept = { head: 'old', fingerprint: 'f', tree: 't1' }

  expect(gateFreshness(kept, 'abc', clean, 't1', clean)).toBe('current')
  expect(gateFreshness(kept, 'abc', clean, 't2', clean)).toBe('stale')
  expect(gateFreshness(kept, 'abc', 'dirty', 't1', clean)).toBe('stale')
  expect(gateFreshness(kept, 'abc', clean, null, clean)).toBe('unknown')
  expect(gateFreshness({ ...kept, tree: null }, 'abc', clean, 't1', clean)).toBe('stale')
  expect(gateFreshness({ ...kept, tree: null }, 'old', 'f', null, clean)).toBe('current')
  expect(gateFreshness({ ...kept, tree: null }, 'old', 'g', null, clean)).toBe('stale')
})

/** The part of the engine `readRecords` uses: the files it reads and the commands it runs, which are noted in `calls`. */
function stub(files: Record<string, string>, replies: Record<string, string>, calls: string[]): EngineInterface {
  const run = async (argv: readonly string[]) => {
    const line = argv.join(' ')
    const stdout = replies[line]

    calls.push(line)

    return { exitCode: stdout === undefined ? 127 : 0, stdout: stdout ?? '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
  }
  const read = async (path: string) => {
    const text = files[path]

    if (text === undefined) throw new Error(`no file ${path}`)

    return text
  }

  return { process: { run }, fs: { read } } as unknown as EngineInterface
}

test('readRecords asks git for HEAD tree only for a moved gate', async () => {
  const calls: string[] = []
  const replies = { 'git diff HEAD --binary -- . :(exclude).tasks/': '', 'git ls-files --others --exclude-standard -- . :(exclude).tasks/': '', 'git rev-parse HEAD^{tree}': 't1\n' }
  const moved = await readRecords(stub({ [GATE]: await gateFile({ head: 'old', fingerprint: 'f', rows: [] }) }, replies, calls), TREE, BRANCH, 'abc')

  expect(moved.gate?.freshness).toBe('current')
  expect(calls).toContain('git rev-parse HEAD^{tree}')

  calls.length = 0
  await readRecords(stub({ [GATE]: await gateFile({ head: 'abc', fingerprint: 'f', rows: [] }) }, replies, calls), TREE, BRANCH, 'abc')

  expect(calls).not.toContain('git rev-parse HEAD^{tree}')
})
