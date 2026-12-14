import { expect, test } from 'claude-code/testing'

import { questionKey } from '../inbox/collect'
import { readEntries } from '../inbox/store'
import { itemsKey } from '../items/registry'
import { slug } from '../view/inbox'
import { fakeHost, ROOT, TREE } from './fixtures'
import { UNREADABLE_ITEMS } from './inbox-cards-kit'
import { SLUG } from './items-kit'
import { startSession } from './session-kit'
import { ask, close, openInbox, pick, shownText, titles } from './inbox-kit'
import { ELSEWHERE, FILE, HOST, QUESTIONS } from './questions-kit'
import { registeredPlan, start } from './registered-kit'
import { keptScope, unreadableScope } from './scope-kit'

const PLAN_WORK = `  Work: plan:${SLUG} · ${ROOT}`

const Q4 = 'Q4 Does select-all cover only the current page?'

test("a question is written in the file's layout, with a multi-line text joined onto one line", async ($, on) => {
  const trace = fakeHost(on, HOST)

  await startSession($)
  await ask($, 'Does select-all cover only the current page?\nSecond line', { worktree: TREE, options: ['current page', 'all matching rows'], context: 'affects T3' })
  await openInbox($).then(ui => ui.unmount())

  expect(trace.files.get(QUESTIONS)).toBe(
    [
      '# Questions',
      '',
      '## Open questions',
      '',
      '- **Q1** (asked 1970-01-01): Does select-all cover only the current page? Second line',
      '  Options: current page · all matching rows',
      '  Context: affects T3',
      '',
    ].join('\n'),
  )
  expect(trace.files.has(`${QUESTIONS}.tmp`)).toBe(false)
})

test('a worktree writes to the questions file of its branch', async ($, on) => {
  const trace = fakeHost(on, HOST)

  await startSession($)
  await openInbox($).then(ui => ui.unmount())
  await ask($, 'Ship it?', { worktree: TREE })

  expect(trace.files.get(QUESTIONS)).toContain('- **Q1** (asked 1970-01-01): Ship it?')
})

test('questions come back from the files after the atom is cleared, with their ids and the tab keys', async ($, on) => {
  fakeHost(on, { ...HOST, files: { [QUESTIONS]: FILE } })
  await startSession($)

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual([Q4])
  await pick(ui, questionKey({ worktree: TREE, id: 'Q4' }), 0)
  expect(await shownText(ui)).toContain('current page')
  await ui.unmount()

  await close($, 'Q4')

  const next = await ask($, 'Another?', { worktree: TREE })

  expect(next.result).toMatch(/^Asked as Q6;/)
})

test('Send writes Answered under the question and close_question writes Closed; neither deletes it', async ($, on) => {
  const trace = fakeHost(on, { ...HOST, files: { [QUESTIONS]: FILE.replace('- **Q5**', '- **Q9** (asked 2026-12-10): Another?\n- **Q5**') } })

  await startSession($)

  const ui = await openInbox($)

  await pick(ui, questionKey({ worktree: TREE, id: 'Q4' }), 0)
  await ui.press({ key: 'send' })
  await ui.unmount()
  await close($, 'Q9', { reason: 'moot' })

  const text = trace.files.get(QUESTIONS) ?? ''

  expect(text).toContain('  Context: affects the Table selection model in T3.\n  Answered: current page (1970-01-01)\n')
  expect(text).toContain('- **Q9** (asked 2026-12-10): Another?\n  Closed: moot (1970-01-01)\n')
  expect(text).toContain('- **Q5**')
})

test('a question whose Work line stands last is settled by a line after it, and reads back settled with its work', async ($, on) => {
  const text = FILE.replace('T3.\n', `T3.\n${PLAN_WORK}\n`).replace('- **Q5**', '- **Q9** (asked 2026-12-10): Another?\n' + PLAN_WORK + '\n- **Q5**')
  const trace = fakeHost(on, { ...HOST, files: { [QUESTIONS]: text } })

  await startSession($)

  const ui = await openInbox($)

  await pick(ui, questionKey({ worktree: TREE, id: 'Q4' }), 0)
  await ui.press({ key: 'send' })
  await ui.unmount()
  await close($, 'Q9', { reason: 'moot' })

  const settled = trace.files.get(QUESTIONS) ?? ''

  expect(settled).toContain(`${PLAN_WORK}\n  Answered: current page (1970-01-01)\n`)
  expect(settled).toContain(`${PLAN_WORK}\n  Closed: moot (1970-01-01)\n`)
  expect(readEntries(settled, TREE, QUESTIONS).filter(entry => entry.question.id !== 'Q5').map(entry => [entry.isSettled, entry.question.work])).toEqual([[true, { repo: ROOT, id: `plan:${SLUG}` }], [true, { repo: ROOT, id: `plan:${SLUG}` }]])
})

test('a question asked before the first refresh does not reuse an id its file already holds', async ($, on) => {
  const trace = fakeHost(on, { ...HOST, files: { [QUESTIONS]: FILE.replace('Q4', 'Q1').replace('Q5', 'Q2') } })

  const asked = await ask($, 'Another?', { worktree: TREE })

  expect(asked.result).toMatch(/^Asked as Q3;/)
  expect(trace.files.get(QUESTIONS)).toContain('- **Q3** (asked 1970-01-01): Another?')
})

test('a question asked and closed with a path inside the worktree is settled in the worktree\'s file', async ($, on) => {
  const trace = fakeHost(on, HOST)

  await startSession($)
  await openInbox($).then(ui => ui.unmount())
  await ask($, 'Ship it?', { worktree: `${TREE}/src` })

  const closed = await close($, 'Q1', { worktree: `${TREE}/src`, reason: 'moot' })

  expect(JSON.stringify(closed)).toContain('Q1 closed.')
  expect(trace.files.get(QUESTIONS)).toContain('Closed: moot')
})

test('a question another session settled in the file leaves the open list on the next refresh', async ($, on) => {
  const trace = fakeHost(on, HOST)

  await startSession($)
  await openInbox($).then(ui => ui.unmount())
  await ask($, 'Ship it?', { worktree: TREE })
  trace.files.set(QUESTIONS, `${trace.files.get(QUESTIONS) ?? ''}  Closed: moot (2026-12-11)\n`)

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual([])
  await ui.unmount()
})

test('the same question number in two worktrees is answered and closed for its own worktree only', async ($, on) => {
  const trace = fakeHost(on, { ...HOST, files: { [QUESTIONS]: FILE, [ELSEWHERE]: FILE } })

  await startSession($)

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual([Q4, Q4])
  await pick(ui, questionKey({ worktree: TREE, id: 'Q4' }), 0)
  await ui.press({ key: 'send' })

  expect(trace.files.get(QUESTIONS)).toContain('Answered: current page')
  expect(trace.files.get(ELSEWHERE)).not.toContain('Answered: current page')
  expect(await titles(ui)).toEqual([Q4])
  await ui.unmount()
})

test('close_question without a worktree names the worktrees when the id is ambiguous, and with one closes just that question', async ($, on) => {
  const trace = fakeHost(on, { ...HOST, files: { [QUESTIONS]: FILE, [ELSEWHERE]: FILE } })

  await startSession($)
  await openInbox($).then(ui => ui.unmount())

  const ambiguous = await close($, 'Q4')

  expect(JSON.stringify(ambiguous)).toContain(ROOT)
  expect(JSON.stringify(ambiguous)).toContain(TREE)

  await close($, 'Q4', { worktree: ROOT, reason: 'moot' })
  expect(trace.files.get(ELSEWHERE)).toContain('Closed: moot')
  expect(trace.files.get(QUESTIONS)).not.toContain('Closed: moot')
})

test('a question without a worktree is written to the base checkout\'s file', async ($, on) => {
  const trace = fakeHost(on, HOST)

  await startSession($)

  const asked = await ask($, 'Which database?')

  expect(asked.result).toMatch(/^Asked as Q1; the person was notified\. Carry on/)
  expect(trace.files.get(ELSEWHERE)).toContain('- **Q1** (asked 1970-01-01): Which database?')
})

test('a question without a worktree is back after a restart with its number, and the next one is higher', async ($, on) => {
  fakeHost(on, { ...HOST, files: { [ELSEWHERE]: FILE } })
  await startSession($)

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual([Q4])
  await ui.unmount()
  expect((await ask($, 'And the cache?')).result).toMatch(/^Asked as Q6;/)
})

test('a question without a worktree gets a higher number than the file holds, also before the first refresh', async ($, on) => {
  fakeHost(on, { ...HOST, files: { [ELSEWHERE]: FILE } })

  const asked = await ask($, 'Another?')

  expect(asked.result).toMatch(/^Asked as Q6;/)
})

test('a question asked where there is no repository is kept in memory and the reply says so', async ($, on) => {
  const trace = fakeHost(on, { ...HOST, engineRepo: null })

  await startSession($, '/nowhere')

  const asked = await ask($, 'Which database?')

  expect(asked.result).toMatch(/^Asked as Q1; the person was notified\. It is not saved: .*not in a repository.*; lost if the session restarts\./)
  expect([...trace.files.keys()].filter(path => path.endsWith('questions.md'))).toEqual([])
})

test('a question asked outside a repository is closed by its answer once the session is in one', async ($, on) => {
  const host = { ...HOST, cwd: '/nowhere' }
  fakeHost(on, host)

  await startSession($, '/nowhere')
  await ask($, 'Which database?')

  host.cwd = TREE
  await startSession($)

  const ui = await openInbox($)

  await ui.input({ key: `answer-${slug(questionKey({ worktree: null, id: 'Q1' }))}`, text: 'sqlite' })
  await ui.press({ key: 'send' })
  await ui.unmount()

  expect((await close($, 'Q1')).result).toBe('Q1 was not open.')
})

test('a question asked while this session has unmerged work is written with that work, and reads back with it', async ($, on) => {
  const { files } = await start($, on, registeredPlan())

  await ask($, 'Which database?')

  const text = files.get(ELSEWHERE) ?? ''

  expect(text).toContain(`- **Q1** (asked 1970-01-01): Which database?\n${PLAN_WORK}\n`)
  expect(readEntries(text, ROOT, ELSEWHERE).map(entry => entry.question.work)).toEqual([{ repo: ROOT, id: `plan:${SLUG}` }])
})

test('a question asked while the registry cannot be read any more is written with the work this session had', async ($, on) => {
  const { files, store } = await start($, on, registeredPlan())

  await openInbox($).then(ui => ui.unmount())
  store.set(itemsKey(ROOT), UNREADABLE_ITEMS)
  await openInbox($).then(ui => ui.unmount())
  await ask($, 'Which database?')

  expect(files.get(ELSEWHERE)).toContain(PLAN_WORK)
})

test('a question is written with the attached work when this session has none of its own', async ($, on) => {
  keptScope(on, { kind: 'item', repo: ROOT, id: `plan:${SLUG}` })

  const { files } = await start($, on, { ...registeredPlan(), session: 's2' })

  await ask($, 'Which database?')

  expect(files.get(ELSEWHERE)).toContain(PLAN_WORK)
})

test('a question is still asked when the scope cannot be read, and the person is told', async ($, on) => {
  unreadableScope(on, 'the store is gone')

  const { files, toasts } = await start($, on, { ...registeredPlan(), session: 's2' })

  expect((await ask($, 'Which database?')).result).toMatch(/^Asked as Q1;/)
  expect(files.get(ELSEWHERE)).not.toContain('Work:')
  expect(toasts).toEqual([expect.stringMatching(/^The scope could not be read: .*the store is gone/), expect.stringContaining('Which database?')])
})

test('a question whose session state cannot be written is asked once, answers as any saved one, and a toast names the reason', async ($, on) => {
  const trace = fakeHost(on, HOST)

  on('state.set', { plugin: 'workflow', key: 'asked' } as object, () => ({ deny: 'asked is locked' }))
  await startSession($)
  await openInbox($).then(ui => ui.unmount())

  const asked = await ask($, 'Which database?', { worktree: TREE })
  const ui = await openInbox($)

  expect(asked.result).toMatch(/^Asked as Q1;/)
  expect(await titles(ui)).toEqual(['Q1 Which database?'])
  expect(trace.toasts).toContainEqual(expect.stringMatching(/^Which session asked the question could not be kept: .*asked is locked$/))
  await ui.unmount()
})
