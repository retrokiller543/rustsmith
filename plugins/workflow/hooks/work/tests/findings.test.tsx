import { expect, test } from 'claude-code/testing'

import { COMMON_DIR_REPLY, EXCLUDE, fakeHost, NO_FORGE, sha256, startSession, TREE, type Host, type TestEngine, type TestOn } from './fixtures'
import { openInbox, titles } from './inbox-kit'

const RECORDS = `${TREE}/.tasks/feat+42-tz`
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
      ...NO_FORGE,
      ...COMMON_DIR_REPLY,
      'git diff HEAD --binary': { stdout: 'diff' },
      'git ls-files --others': { stdout: '' },
      ...extra.commands,
    },
    heads: { [TREE]: 'abc' },
    files: { [EXCLUDE]: '# git ls-files --others --exclude-from=.git/info/exclude\n', ...files },
  })
}

async function spawnReviewer($: TestEngine, subagentType = 'rules:reviewer') {
  await $.agent.spawn({
    tool_use_id: 't1',
    prompt: `**Worktree:** ${TREE}\nReview the working tree against GENERAL-2, GENERAL-13 and GENERAL-18.`,
    description: 'review rules',
    subagentType,
    parentModel: 'claude-opus-5-5',
    provider: { plugin: 'rules', tier: 'user' },
    background: false,
    fork: false,
  })
}

async function report($: TestEngine, input: Record<string, unknown>, agentId?: string) {
  return $.tool.call({ tool: 'mcp__workflow__report_findings', ...input, ...(agentId === undefined ? {} : { agentId }) })
}

async function finish($: TestEngine) {
  return $.agent.report({
    agentId: 'a1',
    subagentType: 'rules:reviewer',
    provider: { plugin: 'rules', tier: 'user' },
    status: 'completed',
    text: 'GENERAL-2 FAIL …\nGENERAL-18 MANUAL …',
  })
}

test('a reviewer\'s findings are recorded and its report becomes a work order without the manual question', async ($, on) => {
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
      '1 question went to the user\'s Needs you tab (GENERAL-18). The Review step stays open until their answers arrive as a message. Do not ask them yourself.',
    ].join('\n\n'),
  )
  expect(reported.text).not.toContain('retry path')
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

test('a reviewer starts knowing what the user already decided, and its repeat is not asked again', async ($, on) => {
  const decided = { version: 1, decisions: [{ key: 'review:GENERAL-18:src/tz.rs', kind: 'review', id: 'GENERAL-18', subject: 'src/tz.rs', question: 'q', answer: 'ignore', at: '2026-12-10T17:00:00Z' }] }
  const trace = host(on, { [`${RECORDS}/decisions.json`]: JSON.stringify(decided) })

  await startSession($)
  await (await openInbox($)).unmount()
  await spawnReviewer($)
  await report($, { findings: FINDINGS }, 'a1')

  const reported = await finish($)

  expect(trace.spawned[0]).toContain('Already decided by the user; report these PASS, not MANUAL:\n- GENERAL-18 src/tz.rs: "ignore"')
  expect(reported.text).not.toContain('Needs you')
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
