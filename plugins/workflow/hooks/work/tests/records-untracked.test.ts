import type { EngineInterface } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { readRecords } from '../records'
import { BRANCH, TREE } from './fixtures'
import { gateFile } from './open-pr-kit'
import { sha256 } from './session-kit'

const GATE = `${TREE}/.tasks/feat+42-tz/gate.json`
const SPEC = '-- . :(exclude).tasks/'
const NAMES = ['a b.txt', 'line\nbreak.txt', 'say "hi".txt']
const LISTED = `${NAMES.join('\0')}\0`
const DIFF = 'git diff HEAD --binary ' + SPEC
const PLAIN = 'git ls-files --others --exclude-standard ' + SPEC
const NUL_LIST = 'git ls-files --others --exclude-standard -z ' + SPEC
const LS_TREE = `git --literal-pathspecs ls-tree -r -z t1 -- ${NAMES.join(' ')}`
const HASH = `git hash-object -- ${NAMES.join(' ')}`
const IN_TREE = NAMES.map((name, at) => `100644 blob h${at}\t${name}\0`).join('')
const HASHES = 'h0\nh1\nh2\n'

/** What the test replies to each command line; a line not here fails as an unknown command does. */
type Replies = Record<string, string>

/** The part of the engine `readRecords` uses, noting each command in `calls`. */
function stub(replies: Replies, calls: string[], gate: string | null): EngineInterface {
  const run = async (argv: readonly string[]) => {
    const line = argv.join(' ')
    const stdout = replies[line]

    calls.push(line)

    return { exitCode: stdout === undefined ? 127 : 0, stdout: stdout ?? '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
  }
  const read = async (path: string) => {
    if (path === GATE && gate !== null) return gate

    throw new Error(`no file ${path}`)
  }

  return { process: { run }, fs: { read } } as unknown as EngineInterface
}

/** The replies of a worktree at the reviewed commit whose fingerprint matches the gate: a diff and untracked files `LISTED`. */
function dirty(extra: Replies = {}): Replies {
  return { [DIFF]: 'D', [PLAIN]: NAMES.join('\n') + '\n', [NUL_LIST]: LISTED, [LS_TREE]: IN_TREE, [HASH]: HASHES, ...extra }
}

/** A passing gate with a tree, at `abc` and the fingerprint of `dirty`. */
async function gateOfDirty(): Promise<string> {
  return gateFile({ head: 'abc', fingerprint: await sha256('D' + NAMES.join('\n') + '\n'), tree: 't1' })
}

/** The freshness `readRecords` gives a gate at HEAD `abc` against these replies, and the commands it ran. */
async function freshnessUnder(replies: Replies, gate: string | null): Promise<{ freshness: string | undefined; calls: string[] }> {
  const calls: string[] = []
  const records = await readRecords(stub(replies, calls, gate), TREE, BRANCH, 'abc')

  return { freshness: records.gate?.freshness, calls }
}

test('untracked files with the content of the reviewed tree keep the gate current, names with spaces, quotes and newlines included', async () => {
  expect((await freshnessUnder(dirty(), await gateOfDirty())).freshness).toBe('current')
})

test('an untracked file edited since the review, or one the reviewed tree lacks, makes the gate stale', async () => {
  expect((await freshnessUnder(dirty({ [HASH]: 'h0\nXX\nh2\n' }), await gateOfDirty())).freshness).toBe('stale')
  expect((await freshnessUnder(dirty({ [LS_TREE]: IN_TREE.split('\0').slice(0, 2).join('\0') + '\0' }), await gateOfDirty())).freshness).toBe('stale')
})

test('git failing on the comparison makes the freshness unknown, which no pass counts as', async () => {
  const { [LS_TREE]: _lost, ...withoutTree } = dirty()
  const { [HASH]: _unhashed, ...withoutHash } = dirty()
  const { [NUL_LIST]: _unlisted, ...withoutList } = dirty()

  expect((await freshnessUnder(withoutTree, await gateOfDirty())).freshness).toBe('unknown')
  expect((await freshnessUnder(withoutHash, await gateOfDirty())).freshness).toBe('unknown')
  expect((await freshnessUnder(withoutList, await gateOfDirty())).freshness).toBe('unknown')
})

test('no extra git call without a gate, with a clean worktree, with a stale gate or a gate without a tree, and the comparison only reads', async () => {
  const clean = { [DIFF]: '', [PLAIN]: '' }
  const noTree = await gateFile({ head: 'abc', fingerprint: await sha256('D' + NAMES.join('\n') + '\n'), tree: null })
  const stale = await gateFile({ head: 'abc', fingerprint: 'other', tree: 't1' })
  const noExtra = (calls: string[]) => calls.filter(line => line.includes('-z') || line.includes('hash-object') || line.includes('ls-tree'))

  expect(noExtra((await freshnessUnder(dirty(), null)).calls)).toEqual([])
  expect(noExtra((await freshnessUnder(clean, await gateFile({ head: 'abc', tree: 't1' }))).calls)).toEqual([])
  expect(noExtra((await freshnessUnder(dirty(), stale)).calls)).toEqual([])
  expect(noExtra((await freshnessUnder(dirty(), noTree)).calls)).toEqual([])

  const { calls } = await freshnessUnder(dirty(), await gateOfDirty())

  expect(calls.filter(line => /\b(add|write-tree|read-tree|update-index|checkout|reset)\b/.test(line))).toEqual([])
})
