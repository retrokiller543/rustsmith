import { expect, test } from 'claude-code/testing'

import type { ActItem } from '../items/model'
import { BRANCH, fakeHost, NO_FORGE, REQUEST } from './fixtures'
import { cellsOf } from '../view/cells'
import { BOTTOM, FOLDER, UPPER } from './items-kit'
import { REGISTERED, registeredPlan, tick, UPPER_FOLDER } from './registered-kit'
import { mountBand, openSidebar, runWork, startSession, texts } from './session-kit'
import { forgeOf, openWork, pull, READ_THREADS, startWork, watching } from './work-tab-kit'

const BUILT: ActItem = { kind: 'act', session: 's1', goal: 'ship the core', issues: [], base: 'main', branch: { name: BOTTOM, tasks: [], worktree: FOLDER, pull: null }, handedOffAt: null }
const UNREADABLE = { ...NO_FORGE, 'git remote get-url origin': { stdout: 'git@code.example.org:acme/app.git\n' } }

/** What the band drew, as one row. */
async function bandRow($: Parameters<typeof mountBand>[0]): Promise<string> {
  const band = await mountBand($, 120)
  const row = (await band.findAll({ type: 'Text' })).map(text => text.text ?? '').join('')

  await band.unmount()

  return row
}

test('a built item whose forge was not read is marked unread in the card and in the band', async ($, on) => {
  await startWork($, on, [BUILT], [], { commands: UNREADABLE })

  const ui = await openWork($, 60)
  const card = await texts(ui)

  await ui.unmount()
  expect(card).toEqual(expect.arrayContaining([' SHIP ? ', '●Ship ?', 'built, pull requests not read yet']))
  expect(await bandRow($)).toContain('Ship?')
})

test('small work with no passed gate is marked unread at build while the forge was not read', async ($, on) => {
  await startWork($, on, [BUILT], [], { gates: [], commands: UNREADABLE })

  const ui = await openWork($, 60)
  const card = await texts(ui)

  await ui.unmount()
  expect(card).toEqual(expect.arrayContaining([' BUILD ? ', '●Build ?', 'being built, pull requests not read yet']))
  expect(card).not.toContain('being built')
  expect(await bandRow($)).toContain('Build?')
})

test('a plan whose branch has tasks is a sure build though the forge was not read', async ($, on) => {
  await startWork($, on, [registeredPlan(UPPER_FOLDER)], [], { gates: [], commands: UNREADABLE }, { bottom: REGISTERED })

  const ui = await openWork($, 60)
  const card = await texts(ui)

  await ui.unmount()
  expect(card).toContain('being built')
  expect(await bandRow($)).toContain('Build ')
  expect(await bandRow($)).not.toContain('Build?')
})

test('a branch at ship with no worktree is marked unread, though its pull request number is kept', async ($, on) => {
  const [first] = registeredPlan().stacks
  const gone = { ...registeredPlan(), handedOffAt: '2026-12-12T10:00:00Z', stacks: [{ ...(first ?? { name: 'Stack 1', base: 'main' }), branches: [{ name: BOTTOM, tasks: ['T1'], worktree: null, pull: 12 }] }] }

  await startWork($, on, [gone], [], {}, { draft: tick(REGISTERED, 'T1') })

  const ui = await openWork($, 60)
  const card = await texts(ui)

  await ui.unmount()
  expect(card).toEqual(expect.arrayContaining([' SHIP ? ', '●Ship ?', 'built, pull requests not read yet']))
  expect(card).not.toContain('built, no pull request yet')
  expect(await bandRow($)).toContain('Ship?')
})

test('a re-read of the forge that fails leaves green marked unread in the card and in the band', async ($, on) => {
  let isDown = false
  const commands = { ...forgeOf([pull()]), ...READ_THREADS }

  await startWork($, on, [BUILT], [], { commands, files: { [REQUEST]: watching(1) }, respond: line => (isDown && line.startsWith('gh pr list') ? { exitCode: 1, stderr: 'no network' } : undefined) })

  const read = await openWork($, 60)
  const before = await texts(read)

  await read.unmount()
  expect(before).toEqual(expect.arrayContaining([' GREEN ', 'green, not handed off yet']))
  expect(await bandRow($)).not.toContain('Green?')

  isDown = true
  await runWork($, 'work')

  const ui = await openWork($, 60)
  const card = await texts(ui)

  await ui.unmount()
  expect(card).toEqual(expect.arrayContaining([' GREEN ? ', '●Green ?', 'green so far, some facts not read']))
  expect(card).not.toContain('green, not handed off yet')
  expect(await bandRow($)).toContain('Green?')
})

test('a long row of a branch in an unfolded run keeps its lead, and nothing is drawn wider than the pane', async ($, on) => {
  const commands = { ...forgeOf([pull(), pull({ number: 13, branch: UPPER })]), ...READ_THREADS }

  await startWork($, on, [registeredPlan(UPPER_FOLDER)], [], { commands, files: { [REQUEST]: watching(2) } }, { upper: tick(REGISTERED, 'T2') })

  const ui = await openWork($, 24)
  const fold = (await ui.findAll({})).find(element => element.key?.startsWith('fold-'))?.key

  await ui.press({ key: fold ?? 'fold-' })

  const drawn = await texts(ui)

  await ui.unmount()
  expect(drawn.some(text => text.startsWith('   ├─ #12 '))).toBe(true)
  expect(drawn.some(text => text.startsWith('   └─ #13 '))).toBe(true)
  expect(drawn).toContain('WATCH · 2 pull requests')
  expect(drawn.filter(text => cellsOf(text) > 24)).toEqual([])
})

test('without registered work the tab draws only its checkouts and the forge line', async ($, on) => {
  fakeHost(on, { commands: NO_FORGE })
  await startSession($)

  const ui = await openSidebar($)
  const drawn = await texts(ui)

  await ui.unmount()
  expect(drawn).toEqual([`OTHER CHECKOUTS · 2 ${'─'.repeat(40)}`, 'main', '← here', BRANCH, '← here', 'no origin remote'])
})
