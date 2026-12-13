import { expect, test } from 'claude-code/testing'

import { REQUEST } from './fixtures'
import { askedTab, listed, markdown, openInbox, request, requestHost, shownText, titles } from './inbox-kit'

const REPLY = { number: 12, kind: 'reply', summary: 'rename to parse_offset' }
const TITLE = '#12 reply: rename to parse_offset'
const PROMPT = '- Pending reply for #12 (rename to parse_offset)'
const DRAFTS = ['Renamed in the next push.', 'It stays as it is.'] as const

/** The one message that carries these answers. */
function message(...lines: string[]): string {
  return ['My answers from the Needs you tab:', '', ...lines].join('\n')
}

for (const { what, ids, named } of [
  { what: 'ids of their own', ids: ['inline:913', 'inline:914'], named: `${PROMPT} [inline:914]: approve` },
  { what: 'one id', ids: ['inline:913', 'inline:913'], named: `${PROMPT} [inline:913], number 2 of 2 named so in pending: approve` },
  { what: 'no id', ids: [undefined, undefined], named: `${PROMPT}, number 2 of 2 named so in pending: approve` },
]) {
  test(`two held replies of one summary with ${what} each open with their own draft, and approving one leaves the other`, async ($, on) => {
    const pending = DRAFTS.map((draft, at) => ({ ...REPLY, id: ids[at], draft }))
    const { trace, ui } = await askedTab($, on, [], { host: requestHost([], pending) })
    const [first, second] = await listed(ui)

    expect(await markdown(ui)).toEqual([DRAFTS[0]])
    await ui.press({ key: `open-${second?.id}` })
    expect(await markdown(ui)).toEqual([DRAFTS[1]])
    await ui.press({ key: `choice-${second?.id}-0` })
    expect((await ui.find({ key: `open-${first?.id}` }))?.text).not.toContain('✓')

    await ui.press({ key: 'send' })
    expect(trace.prompts).toEqual([message(named)])
    expect(await titles(ui)).toEqual([TITLE])
    expect(await markdown(ui)).toEqual([DRAFTS[0]])
    await ui.unmount()
  })
}

test('two held replies that are the same in everything are answered by one answer', async ($, on) => {
  const held = { ...REPLY, id: 'inline:913', draft: DRAFTS[0] }
  const { trace, ui } = await askedTab($, on, [], { host: requestHost([], [held, held]) })
  const [, second] = await listed(ui)

  await ui.press({ key: `open-${second?.id}` })
  await ui.press({ key: `choice-${second?.id}-0` })
  await ui.press({ key: 'send' })
  expect(trace.prompts).toEqual([message(`${PROMPT} [inline:913]: approve`, `${PROMPT} [inline:913]: approve`)])
  expect(await titles(ui)).toEqual([])
  await ui.unmount()
})

for (const [what, changed] of [['draft', { draft: DRAFTS[1] }], ['id', { id: 'inline:914' }], ['list of files', { files: ['src/tz.rs', 'src/io.rs'] }]] as const) {
  test(`a held reply whose ${what} changes after Approve was picked has no answer any more`, async ($, on) => {
    const held = { ...REPLY, id: 'inline:913', draft: DRAFTS[0], files: ['src/tz.rs'] }
    const { trace, ui } = await askedTab($, on, [], { host: requestHost([], [held]) })
    const [card] = await listed(ui)

    await ui.press({ key: `choice-${card?.id}-0` })
    expect(await shownText(ui)).toContain('→ approve')
    await ui.unmount()
    trace.files.set(REQUEST, request([], [{ ...held, ...changed }]))

    const again = await openInbox($)

    expect(await titles(again)).toEqual([TITLE])
    expect(await shownText(again)).not.toContain('→ approve')
    await again.press({ key: 'send' })
    expect(trace.prompts).toEqual([])
    await again.unmount()
  })
}

test('a held fix without an id or a draft, as an older request file has it, is approved by its documented line', async ($, on) => {
  const { trace, ui } = await askedTab($, on, [], { host: requestHost([], [{ number: 12, kind: 'fix', summary: 'split the parser', files: ['src/tz.rs'] }]) })
  const [card] = await listed(ui)

  await ui.press({ key: `choice-${card?.id}-0` })
  await ui.press({ key: 'send' })
  expect(trace.prompts).toEqual([message('- Pending fix for #12 (split the parser): approve')])
  expect(await titles(ui)).toEqual([])
  await ui.unmount()
})
