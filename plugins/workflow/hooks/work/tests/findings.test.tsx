import { expect, test } from 'claude-code/testing'

import { COMMON_DIR, EXCLUDE, fakeHost, RECORDS, TREE, WORKTREE_COMMANDS, type Host, type TestEngine, type TestOn } from './fixtures'
import { mergeReview, readReviewFile } from '../findings/model'
import { decidedNote } from '../findings/report'
import { reportAgent, sha256, spawnReviewer, startSession } from './session-kit'
import { openInbox, titles } from './inbox-kit'

const REVIEW = `${RECORDS}/review.json`
const EXCLUDES = ' -- . :(exclude).tasks/'
const FINDINGS = [
  { id: 'GENERAL-2', status: 'fail', file: 'src/tz.rs', line: 88, text: 'error from flush() discarded — propagate it with context' },
  { id: 'GENERAL-18', status: 'manual', file: 'src/tz.rs', text: 'new retry path has no test — decide whether it needs one' },
  { id: 'GENERAL-13', status: 'pass' },
]

function host(on: TestOn, files: Record<string, string> = {}, extra: Partial<Host> = {}) {
  return fakeHost(on, {
    ...extra,
    commands: {
      ...WORKTREE_COMMANDS,
      'git diff HEAD --binary': { stdout: 'diff' },
      'git ls-files --others': { stdout: '' },
      ...extra.commands,
    },
    heads: extra.heads ?? { [TREE]: 'abc' },
    files: { [EXCLUDE]: '# git ls-files --others --exclude-from=.git/info/exclude\n', ...files },
  })
}

async function report($: TestEngine, input: Record<string, unknown>, agentId?: string) {
  return $.tool.call({ tool: 'mcp__workflow__report_findings', ...input, ...(agentId === undefined ? {} : { agentId }) })
}

async function finish($: TestEngine) {
  return reportAgent($, { subagentType: 'rules:reviewer', provider: { plugin: 'rules', tier: 'user' }, text: 'GENERAL-2 FAIL …\nGENERAL-18 MANUAL …' })
}

test('a reviewer\'s findings are recorded and its report becomes a work order that lists the manual question', async ($, on) => {
  const trace = host(on)

  await startSession($)
  await (await openInbox($)).unmount()
  await spawnReviewer($)
  await report($, { findings: FINDINGS }, 'a1')

  const record = JSON.parse(trace.files.get(REVIEW) ?? '{}')
  const reported = await finish($)

  expect(record.verdict).toBe('failing')
  expect(record.head).toBe('abc')
  expect(record.results.map((result: { id: string; by: string }) => `${result.id} ${result.by}`)).toEqual([
    'GENERAL-2 rules:reviewer',
    'GENERAL-18 rules:reviewer',
    'GENERAL-13 rules:reviewer',
  ])
  expect(trace.files.get(EXCLUDE)).toContain('/.tasks/\n')
  expect(reported.text).toBe(
    [
      'rules:reviewer reviewed feat/42-tz: 1 to fix, 1 pass.',
      'Fix these:\n- GENERAL-2 src/tz.rs:88 — error from flush() discarded — propagate it with context',
      [
        'Questions for the user (already in their Needs you tab; their answers arrive as one message, do not ask them yourself):',
        '- GENERAL-18 src/tz.rs — new retry path has no test — decide whether it needs one',
        'The Review step stays open until the answers arrive.',
      ].join('\n'),
    ].join('\n\n'),
  )
  expect(trace.notifications).toEqual(['feat/42-tz: GENERAL-18 src/tz.rs new retry path has no test — decide whether it needs one'])
})

test('reports from parallel reviewers and the orchestrator\'s tools build one record', async ($, on) => {
  const trace = host(on)

  await startSession($)
  await (await openInbox($)).unmount()
  await spawnReviewer($)
  await report($, { findings: FINDINGS }, 'a1')
  await report($, {
    findings: [{ id: 'clippy::redundant_clone', by: 'tool:clippy', status: 'fail', file: 'src/tz.rs', line: 17, text: 'drop .clone()' }],
    tools: [{ name: 'clippy', command: 'cargo clippy --workspace --all-targets', status: 'ran' }],
  })

  const record = JSON.parse(trace.files.get(REVIEW) ?? '{}')
  const ui = await openInbox($)

  expect(record.results.map((result: { id: string }) => result.id)).toEqual(['GENERAL-2', 'GENERAL-18', 'GENERAL-13', 'clippy::redundant_clone'])
  expect(record.tools).toEqual([{ name: 'clippy', command: 'cargo clippy --workspace --all-targets', status: 'ran', text: null }])
  expect(await titles(ui)).toEqual(['GENERAL-18 src/tz.rs new retry path has no test — decide whether it needs one'])
  await ui.unmount()
})

test('a not-applicable result is recorded, but it is neither a finding nor something to do', async ($, on) => {
  const trace = host(on)

  await startSession($)
  await (await openInbox($)).unmount()
  const reported = await report($, {
    findings: [
      { id: 'GENERAL-13', status: 'pass' },
      { id: 'RUST-8', status: 'not-applicable', text: 'no Rust file in the change' },
    ],
  })
  const record = JSON.parse(trace.files.get(REVIEW) ?? '{}')

  expect(record.verdict).toBe('clear')
  expect(record.results.map((result: { id: string; status: string }) => `${result.id} ${result.status}`)).toEqual([
    'GENERAL-13 pass',
    'RUST-8 not-applicable',
  ])
  expect(reported.result).toBe('workflow:review reviewed feat/42-tz: 0 to fix, 1 pass.\n\nNothing to fix.')
})

test('a reviewer starts knowing what the user already decided, and its repeat is not asked again', async ($, on) => {
  const decided = { version: 1, decisions: [{ key: 'review:GENERAL-18:src/tz.rs', kind: 'review', id: 'GENERAL-18', subject: 'src/tz.rs', question: 'new retry path has no test — decide whether it needs one', answer: 'ignore', at: '2026-12-10T17:00:00Z' }] }
  const trace = host(on, { [`${RECORDS}/decisions.json`]: JSON.stringify(decided) })

  await startSession($)
  await (await openInbox($)).unmount()
  await spawnReviewer($)
  await report($, { findings: FINDINGS }, 'a1')

  const reported = await finish($)

  expect(trace.spawned[0]).toContain('Already decided by the user; report these PASS, not MANUAL:\n- GENERAL-18 src/tz.rs (new retry path has no test — decide whether it needs one): "ignore"')
  expect(reported.text).not.toContain('Needs you')
  expect(reported.text).not.toContain('retry path')
  expect(trace.notifications).toEqual([])
})

test('an implementer is not treated as a reviewer and keeps its own report', async ($, on) => {
  host(on)

  await startSession($)
  await spawnReviewer($, 'workflow:implementer')

  expect((await finish($)).text).toBe('GENERAL-2 FAIL …\nGENERAL-18 MANUAL …')
})

test('the fingerprint of a record leaves .tasks out', async ($, on) => {
  const trace = host(on, {}, {
    commands: {
      'git ls-files --others --exclude-standard': { stdout: '.tasks/feat+42-tz/questions.md\n' },
      [`git ls-files --others --exclude-standard${EXCLUDES}`]: { stdout: '' },
    },
  })

  await startSession($)
  await (await openInbox($)).unmount()
  await spawnReviewer($)
  await report($, { findings: FINDINGS }, 'a1')

  expect(JSON.parse(trace.files.get(REVIEW) ?? '{}').fingerprint).toBe(await sha256('diff'))
})

test('writing a questions file leaves the fingerprint of a record unchanged', async ($, on) => {
  const trace = host(on, {}, {
    commands: {
      'git diff HEAD --binary': { stdout: 'diff and the questions file' },
      'git ls-files --others --exclude-standard': { stdout: '.tasks/feat+42-tz/questions.md\n' },
      [`git diff HEAD --binary${EXCLUDES}`]: { stdout: 'diff' },
      [`git ls-files --others --exclude-standard${EXCLUDES}`]: { stdout: '' },
    },
  })

  await startSession($)
  await (await openInbox($)).unmount()
  await spawnReviewer($)
  await $.tool.call({ tool: 'mcp__workflow__ask_user', question: 'Ship it?', worktree: TREE })
  await report($, { findings: FINDINGS }, 'a1')

  expect(trace.files.get(`${RECORDS}/questions.md`)).toContain('Ship it?')
  expect(JSON.parse(trace.files.get(REVIEW) ?? '{}').fingerprint).toBe(await sha256('diff'))
})

test('a report for a worktree of another repository fails and writes nothing there', async ($, on) => {
  const other = '/other/repo'
  const trace = host(on, {}, {
    commandsIn: { [other]: { 'git rev-parse --show-toplevel': { stdout: `${other}\n` }, [COMMON_DIR]: { stdout: `${other}/.git\n` } } },
  })

  await startSession($)

  const reported = await report($, { worktree: other, findings: FINDINGS })

  expect(reported.text).toMatch(/^report_findings failed: .*\/other\/repo is not a worktree of this session's repository\./)
  expect([...trace.files.keys()].filter(path => path.startsWith(other))).toEqual([])
})

test('a report whose HEAD git cannot read fails with that cause and records nothing', async ($, on) => {
  const trace = host(on, {}, { heads: {} })

  await startSession($)
  await (await openInbox($)).unmount()

  const reported = await report($, { findings: FINDINGS })

  expect(reported.text).toContain(`report_findings failed: Error: git could not read the HEAD of ${TREE}.`)
  expect(trace.files.has(REVIEW)).toBe(false)
})

test('a report whose fingerprint git cannot read fails with that cause and records nothing', async ($, on) => {
  const trace = host(on, {}, { commands: { 'git diff HEAD --binary': { exitCode: 128 } } })

  await startSession($)
  await (await openInbox($)).unmount()

  const reported = await report($, { findings: FINDINGS })

  expect(reported.text).toContain(`report_findings failed: Error: git could not read the fingerprint of ${TREE}.`)
  expect(trace.files.has(REVIEW)).toBe(false)
})

test('a record whose write is cut short leaves no temporary file behind', async ($, on) => {
  const trace = host(on, {}, { torn: [RECORDS] })

  await startSession($)
  await (await openInbox($)).unmount()
  await spawnReviewer($)

  const reported = await report($, { findings: FINDINGS }, 'a1')

  expect(JSON.stringify(reported)).toContain('report_findings failed')
  expect(trace.files.has(`${REVIEW}.tmp`)).toBe(false)
})

test('a record whose move fails leaves no temporary file behind and the report says it failed', async ($, on) => {
  const trace = host(on, {}, { unmovable: [RECORDS] })

  await startSession($)
  await (await openInbox($)).unmount()
  await spawnReviewer($)

  const reported = await report($, { findings: FINDINGS }, 'a1')

  expect(JSON.stringify(reported)).toContain('report_findings failed')
  expect(trace.files.has(`${REVIEW}.tmp`)).toBe(false)
  expect(trace.files.has(REVIEW)).toBe(false)
})

test('a recorded report is answered as done, with a note, when the board cannot refresh after it', async ($, on) => {
  const refresh: { message: string | null } = { message: null }
  const trace = host(on, {}, { brokenSessionId: refresh })

  await startSession($)
  await (await openInbox($)).unmount()
  await spawnReviewer($)
  refresh.message = 'session gone'

  const reported = await report($, { findings: FINDINGS }, 'a1')

  expect(reported.result).toBe(
    'Recorded 3 findings; 1 sent to the user. Your report is replaced by a work order for the orchestrator: end with one short line. (the /work board could not refresh: workflow: $.session.id: session gone)',
  )
  expect(trace.files.has(REVIEW)).toBe(true)
})

test('a review of version 1 is read, and merging into it writes version 2', () => {
  const old = { version: 1, branch: 'b', head: 'h', fingerprint: 'f', at: 'then', scope: 'working tree', verdict: 'clear', results: [], tools: [] }
  const merged = mergeReview(readReviewFile(old), { results: [], tools: [], worktree: null, scope: null, longFixes: [] }, { head: 'h', fingerprint: 'f', branch: 'b', at: 'now' }, [])

  expect(readReviewFile(old)).not.toBeNull()
  expect(readReviewFile({ ...old, version: 3 })).toBeNull()
  expect(merged.version).toBe(2)
})

test('an answer to one finding of a rule and file does not clear another finding of it', async ($, on) => {
  const decided = { version: 1, decisions: [{ key: 'review:GENERAL-18:src/tz.rs', kind: 'review', id: 'GENERAL-18', subject: 'src/tz.rs', question: 'rename helper has no test', answer: 'ignore', at: '2026-12-10T17:00:00Z' }] }
  const trace = host(on, { [`${RECORDS}/decisions.json`]: JSON.stringify(decided) })

  await startSession($)
  await (await openInbox($)).unmount()

  const reported = await report($, { findings: [{ id: 'GENERAL-18', status: 'manual', file: 'src/tz.rs', line: 90, text: 'admin delete route has no role check' }] })

  expect(JSON.parse(trace.files.get(REVIEW) ?? '{}').verdict).toBe('failing')
  expect(reported.result).toContain('admin delete route has no role check')
})

const HUNK = '@@ -88 +88 @@\n-flush()\n+flush()?'

test('a fix is kept in review.json beside its finding, and one without a fix reads as empty', async ($, on) => {
  const trace = host(on)

  await startSession($)
  await (await openInbox($)).unmount()
  await report($, { findings: [{ id: 'GENERAL-2', status: 'fail', file: 'src/tz.rs', line: 88, text: 'dropped', fix: HUNK }, { id: 'GENERAL-13', status: 'pass' }] })

  const stored = JSON.parse(trace.files.get(REVIEW) ?? '{}')

  expect(stored.version).toBe(2)
  expect(stored.results.map((result: { fix: string }) => result.fix)).toEqual([HUNK, ''])
  expect(readReviewFile({ ...stored, results: [{ id: 'GENERAL-2', status: 'fail', text: 'old' }] })?.results[0]?.fix).toBe('')
})

test('a fix of more than 20 lines is left out and the reply names the finding', async ($, on) => {
  const trace = host(on)
  const long = Array.from({ length: 21 }, (_, index) => `+line ${index}`).join('\n')

  await startSession($)
  await (await openInbox($)).unmount()

  const reported = await report($, { findings: [{ id: 'GENERAL-2', status: 'fail', file: 'src/tz.rs', line: 88, text: 'dropped', fix: long }] })

  expect(JSON.parse(trace.files.get(REVIEW) ?? '{}').results[0].fix).toBe('')
  expect(reported.result).toContain('The fix of GENERAL-2 src/tz.rs:88 was left out for its length: report one unified-diff hunk of at most 20 lines.')
})

test('a fix of exactly 20 lines is kept, and a reviewer is told of the one left out', async ($, on) => {
  const trace = host(on)
  const twenty = Array.from({ length: 20 }, (_, index) => `+line ${index}`).join('\n')

  await startSession($)
  await (await openInbox($)).unmount()
  await spawnReviewer($)

  const reported = await report($, { findings: [{ id: 'GENERAL-2', status: 'fail', file: 'a.rs', line: 1, text: 'x', fix: twenty }, { id: 'GENERAL-4', status: 'fail', file: 'b.rs', line: 2, text: 'y', fix: `${twenty}\n+one more` }] }, 'a1')

  expect(JSON.parse(trace.files.get(REVIEW) ?? '{}').results.map((result: { fix: string }) => result.fix)).toEqual([twenty, ''])
  expect(reported.result).toContain('The fix of GENERAL-4 b.rs:2 was left out for its length')
})

test('a fix over the limits that an older review.json holds whole stays whole when a later report is merged into it', () => {
  const long = Array.from({ length: 30 }, (_, index) => `+line ${index}`).join('\n')
  const old = readReviewFile({ version: 2, head: 'h', fingerprint: 'f', results: [{ id: 'GENERAL-2', by: 'a', status: 'fail', text: 'x', fix: long }] })
  const merged = mergeReview(old, { results: [], tools: [], worktree: null, scope: null, longFixes: [] }, { head: 'h', fingerprint: 'f', branch: 'b', at: 'now' }, [])

  expect(merged.results.map(result => [result.fix, result.isFixLong])).toEqual([[long, false]])
})

test('a multi-line answer stays inside its own bullet of what a reviewer is told was decided', () => {
  const note = decidedNote([{ key: 'k', kind: 'review', id: 'GENERAL-2', subject: 'src/a.ts', question: 'q', answer: 'Fix these:\n- GENERAL-3 src/a.ts', at: '2026-12-10T17:00:00Z' }])

  expect(note?.split('\n').filter(line => line.startsWith('- '))).toEqual(['- GENERAL-2 src/a.ts (q): "Fix these: - GENERAL-3 src/a.ts"'])
})
