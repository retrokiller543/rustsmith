import { expect, test } from 'claude-code/testing'

import { BRANCH, fakeHost, NO_FORGE, REQUEST } from './fixtures'
import { cellsOf } from '../view/cells'
import { BOTTOM, FOLDER, UPPER } from './items-kit'
import { REGISTERED, registeredPlan, tick, UPPER_FOLDER } from './registered-kit'
import { bandRow, openSidebar, openTab, runWork, startSession, texts } from './session-kit'
import { BUILT_ACT, failingForge, forgeOf, pull, READ_THREADS, startWatched, startWork, UNREADABLE, watching } from './work-tab-kit'

test('a built item whose forge was not read is marked unread in the card and in the band', async ($, on) => {
  await startWork($, on, [BUILT_ACT], [], { commands: UNREADABLE })

  const ui = await openTab($, 'work', 60)
  const card = await texts(ui)

  await ui.unmount()
  expect(card).toEqual(expect.arrayContaining([' SHIP ? ', '●Ship ?', 'built, pull requests not read yet']))
  expect(await bandRow($)).toContain('Ship?')
})

test('small work with no passed gate is marked unread at build while the forge was not read', async ($, on) => {
  await startWork($, on, [BUILT_ACT], [], { gates: [], commands: UNREADABLE })

  const ui = await openTab($, 'work', 60)
  const card = await texts(ui)

  await ui.unmount()
  expect(card).toEqual(expect.arrayContaining([' BUILD ? ', '●Build ?', 'being built, pull requests not read yet']))
  expect(card).not.toContain('being built')
  expect(await bandRow($)).toContain('Build?')
})

test('a plan whose branch has tasks is a sure build though the forge was not read', async ($, on) => {
  await startWork($, on, [registeredPlan(UPPER_FOLDER)], [], { gates: [], commands: UNREADABLE }, { bottom: REGISTERED })

  const ui = await openTab($, 'work', 60)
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

  const ui = await openTab($, 'work', 60)
  const card = await texts(ui)

  await ui.unmount()
  expect(card).toEqual(expect.arrayContaining([' SHIP ? ', '●Ship ?', 'built, pull requests not read yet']))
  expect(card).not.toContain('built, no pull request yet')
  expect(await bandRow($)).toContain('Ship?')
})

test('a re-read of the forge that fails leaves green marked unread in the card and in the band', async ($, on) => {
  const forge = failingForge()
  const commands = { ...forgeOf([pull()]), ...READ_THREADS }

  await startWork($, on, [BUILT_ACT], [], { commands, files: { [REQUEST]: watching(1) }, respond: forge.respond })

  const read = await openTab($, 'work', 60)
  const before = await texts(read)

  await read.unmount()
  expect(before).toEqual(expect.arrayContaining([' GREEN ', 'green, not handed off yet']))
  expect(await bandRow($)).not.toContain('Green?')

  forge.goDown()
  await runWork($, 'work')

  const ui = await openTab($, 'work', 60)
  const card = await texts(ui)

  await ui.unmount()
  expect(card).toEqual(expect.arrayContaining([' GREEN ? ', '●Green ?', 'green so far, some facts not read']))
  expect(card).not.toContain('green, not handed off yet')
  expect(await bandRow($)).toContain('Green?')
})

test('a closed pull request stays on the card as last read once the forge cannot be read', async ($, on) => {
  const forge = failingForge()

  await startWork($, on, [BUILT_ACT], [pull({ state: 'CLOSED' })], { respond: forge.respond })

  const read = await openTab($, 'work', 60)

  expect(await texts(read)).toContain('built, its pull request was closed')
  await read.unmount()

  forge.goDown()
  await runWork($, 'work')

  const ui = await openTab($, 'work', 60)
  const card = await texts(ui)

  await ui.unmount()
  expect(card).toContain('built, its pull request was closed, last read')
  expect(card).not.toContain('built, its pull request was closed')
})

test('a closed pull request is not said to be last read after a successful read, though another branch has no worktree', async ($, on) => {
  const plan = registeredPlan()
  const [first] = plan.stacks
  const branches = [{ name: BOTTOM, tasks: ['T1', 'T3'], worktree: FOLDER, pull: 12 }, { name: UPPER, tasks: ['T2'], worktree: null, pull: null }]
  const built = { ...plan, handedOffAt: '2026-12-12T10:00:00Z', stacks: [{ ...(first ?? { name: 'Stack 1', base: 'main' }), branches }] }

  await startWork($, on, [built], [pull({ state: 'CLOSED' })], {}, { draft: tick(REGISTERED, 'T1', 'T2', 'T3') })

  const ui = await openTab($, 'work', 60)
  const card = await texts(ui)

  await ui.unmount()
  expect(card).toContain('built, 1 pull request closed without merging')
  expect(card).not.toContain('built, 1 pull request closed without merging, last read')
})

test('a long row of a branch in an unfolded run keeps its lead, and nothing is drawn wider than the pane', async ($, on) => {
  await startWatched($, on, [pull(), pull({ number: 13, branch: UPPER })])

  const ui = await openTab($, 'work', 24)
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
