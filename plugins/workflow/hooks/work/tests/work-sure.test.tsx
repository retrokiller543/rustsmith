import { expect, test } from 'claude-code/testing'

import type { ActItem } from '../items/model'
import { NO_FORGE, REQUEST } from './fixtures'
import { BOTTOM, FOLDER } from './items-kit'
import { mountBand, runWork, texts } from './session-kit'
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
