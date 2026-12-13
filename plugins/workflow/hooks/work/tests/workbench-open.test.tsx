import { expect, test } from 'claude-code/testing'

import { NO_FORGE, fakeHost } from './fixtures'
import { ask, FULL, hotkeys, markdown, mountInbox, shownText } from './inbox-kit'
import { begin, DRAFT, PLAN, show } from './items-kit'
import { runWork, startSession, texts } from './session-kit'
import { mountWorkbench, openWorkbench, viewKeys, type WorkbenchUi } from './workbench-kit'

/** The element id of the item whose Rendered and Source buttons the Workbench draws. */
async function viewId(ui: WorkbenchUi): Promise<string> {
  const [key] = await viewKeys(ui)

  return key?.slice('source-'.length) ?? ''
}

const CONTEXT = 'It names the zone‮ of a time.\n\n- `--tz` is shorter'

test('the open item of Needs you has the choice of Rendered or Source, and Source shows the stored text with its invisible characters named', async ($, on) => {
  fakeHost(on, { commands: NO_FORGE })
  await startSession($)
  await ask($, 'Name the flag?', { context: CONTEXT, options: ['--tz', '--zone'] })

  const ui = await openWorkbench($)
  const id = await viewId(ui)

  expect(await markdown(ui)).toContain(CONTEXT)
  expect(await ui.find({ type: 'Button', key: `rendered-${id}` })).toBeDefined()
  await ui.press({ key: `source-${id}` })
  expect(await markdown(ui)).not.toContain(CONTEXT)
  expect(await shownText(ui)).toContain('It names the zone⟨U+202E⟩ of a time.')
  expect((await ui.find({ key: `source-${id}` }))?.props.variant).toBe('primary')
  await ui.press({ key: `rendered-${id}` })
  expect(await markdown(ui)).toContain(CONTEXT)
  await ui.unmount()
})

test('the Source choice made in the Workbench is drawn again by a Workbench mounted anew and by the Reader, though not by the docked tab, which draws no Source', async ($, on) => {
  fakeHost(on, { commands: NO_FORGE })
  await startSession($)
  await ask($, 'Name the flag?', { context: CONTEXT })

  const first = await openWorkbench($)
  const id = await viewId(first)

  await first.press({ key: `source-${id}` })
  await first.unmount()

  const again = await mountWorkbench($)

  expect(await markdown(again)).not.toContain(CONTEXT)
  expect((await again.find({ key: `source-${id}` }))?.props.variant).toBe('primary')
  await again.unmount()

  const reader = await mountInbox($, FULL)

  expect(await markdown(reader)).not.toContain(CONTEXT)
  expect(await shownText(reader)).toContain('It names the zone⟨U+202E⟩ of a time.')
  await reader.unmount()

  const dock = await mountInbox($)

  expect(await markdown(dock)).toContain(CONTEXT)
  await dock.unmount()
})

test('a plan waiting for approval stands out with its own chip, and its approval is for the stored text it says it is', async ($, on) => {
  await begin($, on, { files: { [DRAFT]: PLAN } })
  await show($)

  const ui = await openWorkbench($)
  const drawn = await texts(ui)

  expect(drawn).toContain(' PLAN APPROVAL ')
  expect(drawn.some(text => text.includes('approved = stored'))).toBe(true)
  expect((await hotkeys(ui)).filter(hotkey => /^[ac]:/.test(hotkey))).toEqual(['a: Approve a', 'c: Changes needed c'])
  await ui.unmount()
})
