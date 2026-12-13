import { expect, test } from 'claude-code/testing'

import { fakeHost, NO_FORGE, RECORDS } from './fixtures'
import { seededGate, WAITING } from './gate-kit'
import { mountReader, openInbox } from './inbox-kit'
import { manualReview, reviewHost } from './remembered-kit'
import { startSession } from './session-kit'
import { TREE, type TestEngine, type TestOn } from './fixtures'

const SOURCE = Array.from({ length: 12 }, (_, index) => `let line_${index + 1} = ${index + 1};`).join('\n')
const HUNK = '@@ -5 +5 @@\n-let line_5 = 5;\n+let line_5 = 50;'

/** What a test sets about the one manual review line of src/tz.rs:5: what its record adds, the files and links of the disk, the heads of the worktrees, and whether the Reader is opened rather than the tab. */
type Setup = { finding?: Record<string, unknown>; files?: Record<string, string>; links?: Record<string, string>; heads?: Record<string, string>; isReader?: boolean }

/** The tab, or the Reader, on that line. */
async function cardWith($: TestEngine, on: TestOn, { finding = {}, files = { [`${TREE}/src/tz.rs`]: SOURCE }, links = {}, heads = {}, isReader = false }: Setup = {}) {
  const base = manualReview('decide it', 5)

  reviewHost(on, { links, heads, files: { ...files, [`${RECORDS}/review.json`]: JSON.stringify({ ...base, results: [{ ...base.results[0], ...finding }] }) } })
  await startSession($)

  const tab = await openInbox($)

  if (!isReader) return tab

  await tab.unmount()

  return mountReader($)
}

async function codes(ui: Awaited<ReturnType<typeof openInbox>>) {
  return (await ui.findAll({ type: 'Code' })).map(({ props }) => props)
}

test('the open card of a review line with a fix shows the fix as a diff and reads nothing from the file', async ($, on) => {
  const ui = await cardWith($, on, { finding: { fix: HUNK }, files: {} })

  expect(await codes(ui)).toEqual([{ source: HUNK, path: 'src/tz.rs', format: 'diff' }])
  await ui.unmount()
})

test('the open card of a review line without a fix shows the lines around its place, numbered from the first', async ($, on) => {
  const ui = await cardWith($, on)

  expect(await codes(ui)).toEqual([{ source: SOURCE.split('\n').slice(1, 8).join('\n'), path: 'src/tz.rs', startLine: 2 }])
  await ui.unmount()
})

test('the open card says why there is no code when the file leads out of the worktree', async ($, on) => {
  const secret = '/home/me/.ssh/key'
  const ui = await cardWith($, on, { finding: { file: 'src/key' }, files: { [secret]: 'private' }, links: { [`${TREE}/src/key`]: secret } })

  expect(await codes(ui)).toEqual([])
  expect(JSON.stringify(await ui.findAll({ type: 'Text' }))).toContain('No code shown: src/key is a link that leads out of the worktree')
  await ui.unmount()
})

test('the code of a finding of a stale review says that the lines may have moved', async ($, on) => {
  const ui = await cardWith($, on, { heads: { [TREE]: 'moved-on' } })

  expect(JSON.stringify(await ui.findAll({ type: 'Text' }))).toContain(`src/tz.rs:5 (the review is stale: the lines may have moved)`)
  await ui.unmount()
})

test('the code of a finding of a review that is not stale carries no such note', async ($, on) => {
  const ui = await cardWith($, on, { heads: { [TREE]: 'abc' } })

  expect(JSON.stringify(await ui.findAll({ type: 'Text' }))).toContain('src/tz.rs:5')
  expect(JSON.stringify(await ui.findAll({ type: 'Text' }))).not.toContain('may have moved')
  await ui.unmount()
})

test('the open card of a gate row shows the fix the review gave for the same rule and file', async ($, on) => {
  const { files, store } = await seededGate([{ ...WAITING, rule: 'GENERAL-4', file: 'src/tz.rs', line: 5 }], 'ledger')
  const base = manualReview('x', 5)
  const review = { ...base, results: [{ ...base.results[0], id: 'GENERAL-4', status: 'fail', fix: HUNK }] }

  fakeHost(on, { commands: NO_FORGE, files: { ...files, [`${RECORDS}/review.json`]: JSON.stringify(review), [`${TREE}/src/tz.rs`]: SOURCE }, store })
  await startSession($)

  const ui = await openInbox($)

  expect(await codes(ui)).toEqual([{ source: HUNK, path: 'src/tz.rs', format: 'diff' }])
  await ui.unmount()
})

test('lines too long to show are left out with the reason, and the pane is still drawn', async ($, on) => {
  const wide = Array.from({ length: 12 }, () => 'x'.repeat(100_000)).join('\n')
  const ui = await cardWith($, on, { files: { [`${TREE}/src/tz.rs`]: wide } })
  const drawn = JSON.stringify(await ui.findAll({ type: 'Text' }))

  expect(await codes(ui)).toEqual([])
  expect(drawn).toContain('No code shown: the lines around line 5 of src/tz.rs are too long to show')
  expect(drawn).toContain('decide it')
  await ui.unmount()
})

test('a fix at the limit and a path at the limit are drawn whole in a pane that is still drawn', async ($, on) => {
  const fix = `@@ -5 +5 @@\n+${'y'.repeat(3980)}`
  const file = `${'d/'.repeat(248)}f.rs`
  const ui = await cardWith($, on, { finding: { fix, file }, files: {} })

  expect(await codes(ui)).toEqual([{ source: fix, path: file, format: 'diff' }])
  await ui.unmount()
})

test('the fix of a finding whose path is over the limit is drawn as a diff named fix, not by the path', async ($, on) => {
  const file = `${'d/'.repeat(300)}f.rs`
  const ui = await cardWith($, on, { finding: { fix: HUNK, file }, files: {} })

  expect(await codes(ui)).toEqual([{ source: HUNK, path: 'fix', format: 'diff' }])
  await ui.unmount()
})

test('a path over the limit and no fix draw no code, and the card is captioned the finding with the reason', async ($, on) => {
  const file = `${'d/'.repeat(300)}f.rs`
  const ui = await cardWith($, on, { finding: { file }, files: {} })
  const drawn = JSON.stringify(await ui.findAll({ type: 'Text' }))

  expect(await codes(ui)).toEqual([])
  expect(drawn).toContain('the finding')
  expect(drawn).toContain('No code shown: the path of the finding is over 500 characters')
  await ui.unmount()
})

test('the Reader shows the code of the open finding rendered and as Source', async ($, on) => {
  const ui = await cardWith($, on, { finding: { fix: HUNK }, files: {}, isReader: true })

  expect(await codes(ui)).toEqual([{ source: HUNK, path: 'src/tz.rs', format: 'diff' }])
  await ui.press({ key: 'hint-source' })
  expect(await codes(ui)).toEqual([{ source: HUNK, path: 'src/tz.rs', format: 'diff' }])
  await ui.unmount()
})

test('an item without a text but with code still says there is no text besides the title as Source', async ($, on) => {
  const ui = await cardWith($, on, { finding: { text: '' }, isReader: true })

  await ui.press({ key: 'hint-source' })
  expect(await codes(ui)).toHaveLength(1)
  expect(JSON.stringify(await ui.findAll({ type: 'Text' }))).toContain('There is no text besides the title.')
  await ui.unmount()
})

test('the open card of a review line whose fix is over the limits shows the lines around its place and says the fix was too long', async ($, on) => {
  const ui = await cardWith($, on, { finding: { fix: `@@ -5 +5 @@\n+${'y'.repeat(200_000)}` } })

  expect(await codes(ui)).toEqual([{ source: SOURCE.split('\n').slice(1, 8).join('\n'), path: 'src/tz.rs', startLine: 2 }])
  expect(JSON.stringify(await ui.findAll({ type: 'Text' }))).toContain('The fix of the review was too long to show.')
  await ui.unmount()
})
