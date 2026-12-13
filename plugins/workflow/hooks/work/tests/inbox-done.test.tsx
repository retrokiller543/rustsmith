import { expect, test } from 'claude-code/testing'

import { BRANCH, fakeHost, NO_FORGE, REQUEST, type TestOn, TREE } from './fixtures'
import { ask, type InboxUi, openInbox, openItem, shownText, titles } from './inbox-kit'
import { mountBand, openSidebar, startSession } from './session-kit'

const REPLY = { number: 12, kind: 'reply', summary: 'rename to parse_offset', url: 'https://github.com/acme/app/pull/12#r9', at: '2026-12-12T10:00:00Z' }
const FIX = { number: 12, kind: 'fix', summary: 'rename to parse_offset', at: '2026-12-12T10:05:00Z' }
const TITLE = '#12 reply: rename to parse_offset'
const BROKEN = '{ "pulls": [{ "number": 12, '
const NEWER = { version: 2, keys: ['d:1'], extra: true }

function request(done: unknown[], pending: unknown[] = []): string {
  return JSON.stringify({ version: 1, pulls: [{ number: 12, branch: BRANCH, worktree: TREE }], handledThrough: 0, pending, done })
}

function host(done: unknown[], pending: unknown[] = []) {
  return { commands: NO_FORGE, files: { [REQUEST]: request(done, pending) } }
}

/** The key the mod keeps for an entry that was seen. */
function keyOf({ kind, at, url, summary }: { kind: string; at: string; url?: string; summary: string }): string {
  return `d:12:${kind}:${at}:${url ?? ''}:${summary}`
}

/** Follows what the mod stores about the notices seen; `kept` is the last value written. */
function seenStore(on: TestOn): { kept: unknown } {
  const store: { kept: unknown } = { kept: undefined }

  on('state.set', { key: 'seen' }, (_, e, next) => {
    store.kept = e.value

    return next(e)
  })

  return store
}

/** Stands in for the store and holds `kept` as an earlier load or another version left it; the tab is not told of a change to it, so a test opens it again. */
function seenBefore(on: TestOn, kept: unknown): { kept: unknown } {
  const store = { kept }
  let version = 1

  on('state.get', { key: 'seen' }, () => ({ value: { value: store.kept as never, version } }))
  on('state.set', { key: 'seen' }, (_, e) => {
    version += 1
    store.kept = e.value

    return { value: { isSet: true as const, version } }
  })

  return store
}

/** Opens the first notice of the watcher on the tab and puts it away. */
async function pressSeen(ui: InboxUi) {
  const notice = (await ui.findAll({ type: 'Button' })).find(button => String(button.props.label).startsWith('#12'))?.key ?? 'open-'

  await ui.press({ key: notice })
  await ui.press({ key: notice.replace('open-', 'seen-') })
}

test('a done entry sits under Notifications with its address as a link, and as its line once it is folded', async ($, on) => {
  fakeHost(on, host([REPLY]))
  await startSession($)

  const ui = await openInbox($)
  const text = await shownText(ui)

  expect(await titles(ui)).toEqual([TITLE])
  expect(text).toContain('NOTIFICATIONS · 1')
  expect((await ui.findAll({ type: 'Link' })).map(link => [link.props.label, link.props.href])).toEqual([[REPLY.url, REPLY.url]])
  expect((await ui.findAll({ type: 'Button' })).map(button => button.props.label)).toContain('Seen')

  await ask($, 'Ship it?', { worktree: TREE })
  await openItem(ui, `q:${TREE}:Q1`)
  expect(await ui.find({ type: 'Link' })).toBeUndefined()
  expect(await shownText(ui)).toContain(REPLY.url)
  await ui.unmount()
})

test('a done entry arrives once as a notification, and Seen takes it away without a message to the lead', async ($, on) => {
  const entry = { ...REPLY, at: '2026-12-12T11:00:00Z' }
  const trace = fakeHost(on, host([]))
  const store = seenStore(on)

  await startSession($)
  await (await openInbox($)).unmount()
  trace.files.set(REQUEST, request([entry]))

  const ui = await openInbox($)

  await ask($, 'Ship it?', { worktree: TREE })
  await ask($, 'And this?', { worktree: TREE })
  expect(trace.notifications.filter(text => text.includes(TITLE))).toHaveLength(1)
  expect(await titles(ui)).toContain(TITLE)

  await pressSeen(ui)
  expect(await titles(ui)).not.toContain(TITLE)
  expect(trace.prompts).toEqual([])
  expect(store.kept).toEqual({ version: 1, keys: [keyOf(entry)] })
  await ui.unmount()
})

for (const [age, stored] of [['this version', (keys: string[]) => ({ version: 1, keys })], ['a version before versions', (keys: string[]) => keys]] as const) {
  test(`a done entry seen in ${age} stays away after a reload, and one no longer listed is forgotten`, async ($, on) => {
    const entry = { ...REPLY, at: `seen in ${age}` }
    const trace = fakeHost(on, host([entry]))
    const store = seenBefore(on, stored([keyOf(entry), 'd:gone']))

    await startSession($)

    const ui = await openInbox($)

    expect(await titles(ui)).toEqual([])
    expect(trace.notifications).toEqual([])
    expect(store.kept).toEqual({ version: 1, keys: [keyOf(entry)] })
    await ui.unmount()
  })
}

test('a handoff that was seen stays seen while a watch, which does not list it, forgets its own old notices', async ($, on) => {
  const key = 'h:plan:2026-12-12-export:2026-12-12T10:00:00.000Z'

  fakeHost(on, host([]))

  const store = seenBefore(on, { version: 1, keys: [key, 'd:gone'] })

  await startSession($)
  await (await openInbox($)).unmount()
  expect(store.kept).toEqual({ version: 1, keys: [key] })
})

test('a list of seen notices of a newer version is left as it is, and the band says to update', async ($, on) => {
  fakeHost(on, host([{ ...REPLY, at: 'newer' }]))

  const store = seenBefore(on, NEWER)

  await startSession($)

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual([TITLE])
  await pressSeen(ui)
  await ui.unmount()

  const again = await openInbox($)
  const band = await mountBand($)

  expect(await titles(again)).toEqual([])
  expect(store.kept).toEqual(NEWER)
  await again.unmount()

  expect((await band.find({ type: 'Text', text: /watching/ }))?.text).toContain('Update the workflow plugin.')
  await band.unmount()
})

test('a done entry is not part of an answer or of Let the agent decide', async ($, on) => {
  const trace = fakeHost(on, host([{ ...REPLY, at: '2026-12-12T12:00:00Z' }]))

  await startSession($)
  await ask($, 'Name the flag?', { worktree: TREE, options: ['--tz'] })

  const ui = await openInbox($)
  const labels = (await ui.findAll({ type: 'Button' })).map(button => button.props.label)

  expect(labels).toContain('Let the agent decide 1')
  await ui.press({ key: 'yolo' })
  expect(trace.prompts).toHaveLength(1)
  expect(trace.prompts[0]).not.toContain('rename to parse_offset')
  expect(await titles(ui)).toEqual([TITLE])
  await ui.unmount()
})

test('two entries with one summary are two items, and one without a number or summary is left out', async ($, on) => {
  const entries = [{ ...REPLY, at: '2026-12-12T13:00:00Z' }, { ...REPLY, at: '2026-12-12T13:05:00Z' }, FIX, { number: 'x', kind: 'fix', summary: 's' }, { number: 12, kind: 'fix', summary: ' ' }, 5]

  fakeHost(on, host(entries))
  await startSession($)

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual([TITLE, TITLE, '#12 fix: rename to parse_offset'])
  await ui.unmount()
})

test('an entry of an unknown kind or without a time is shown, since the list tells what was done unasked', async ($, on) => {
  fakeHost(on, host([{ number: 12, kind: 'merge', summary: 'merged it', at: 'a' }, { number: 12, kind: 'fix', summary: 'no time' }, { number: 12, summary: 'no kind' }]))
  await startSession($)

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual(['#12 done: merged it', '#12 fix: no time', '#12 done: no kind'])
  await ui.unmount()
})

test('Seen on one of two entries of the same time leaves the other', async ($, on) => {
  const at = '2026-12-12T16:00:00Z'

  fakeHost(on, host([{ ...FIX, at, summary: 'first' }, { ...FIX, at, summary: 'second' }]))
  await startSession($)

  const ui = await openInbox($)

  await pressSeen(ui)
  expect(await titles(ui)).toEqual(['#12 fix: second'])
  await ui.unmount()
})

test('a seen key is forgotten once its entry is no longer in the request', async ($, on) => {
  const trace = fakeHost(on, host([{ ...REPLY, at: '2026-12-12T15:00:00Z' }]))
  const store = seenStore(on)

  await startSession($)

  const ui = await openInbox($)

  await pressSeen(ui)
  expect(store.kept).toMatchObject({ keys: [expect.stringContaining('15:00')] })
  trace.files.set(REQUEST, request([]))
  await ui.unmount()
  await (await openInbox($)).unmount()
  expect(store.kept).toEqual({ version: 1, keys: [] })
})

test('a request that is half written does not forget what was seen', async ($, on) => {
  const entry = { ...REPLY, at: '2026-12-12T17:00:00Z' }
  const trace = fakeHost(on, host([entry]))
  const store = seenStore(on)

  await startSession($)

  const ui = await openInbox($)

  await pressSeen(ui)
  trace.files.set(REQUEST, BROKEN)
  await ui.unmount()
  await (await openInbox($)).unmount()
  expect(store.kept).toEqual({ version: 1, keys: [keyOf(entry)] })
})

test('control and turning characters of an entry do not reach the tab or the notification, nor does a link that is no web address', async ($, on) => {
  const dirty = { number: 12, kind: 'reply\x1b', summary: 'see\x1b[2J \u{202e}this\nnow', url: 'javascript:alert(1)', at: 'x\x1b' }
  const trace = fakeHost(on, host([]))

  await startSession($)
  await (await openInbox($)).unmount()
  trace.files.set(REQUEST, request([dirty, { ...dirty, kind: 'fix', url: 'https://x.y/\x1b\u{202e}a' }]))

  const ui = await openInbox($)
  const text = await shownText(ui)

  expect(await titles(ui)).toEqual(['#12 done: see[2J this now', '#12 fix: see[2J this now'])
  expect(text).not.toContain('javascript')
  expect(text).toContain('https://x.y/a')
  expect(`${text}${trace.notifications.join('')}`).not.toMatch(/[\x1b\u{202e}]/u)
  await ui.unmount()
})

test('what waits for the person is drawn without them too, and only its draft keeps its lines', async ($, on) => {
  const pending = { number: 12, kind: 're\x1bply', summary: 'answer\nana\u{202e}', draft: 'Hi\x1b[0m ana,\r\nyes.\u{202e}', files: ['a\x1b.ts'] }

  fakeHost(on, host([], [pending, { ...pending, draft: undefined, summary: 'files' }]))
  await startSession($)

  const ui = await openInbox($)
  const text = await shownText(ui)

  expect(await titles(ui)).toEqual(['#12 reply: answer ana', '#12 reply: files'])
  expect(text).toContain('Hi[0m ana,')
  expect(text).toContain('yes.')
  expect(text).not.toContain('ana, yes.')
  expect(text).toContain('files: a.ts')
  expect(text).not.toMatch(/[\x1b\u{202e}]/u)
  await ui.unmount()
})

test('a branch with such characters does not keep the sidebar from being drawn', async ($, on) => {
  const pulls = [{ number: 12, branch: 'feat/\x1ba\u{202e}', worktree: TREE }]

  fakeHost(on, { commands: NO_FORGE, files: { [REQUEST]: JSON.stringify({ pulls, handledThrough: 0, pending: [] }) } })
  await startSession($)

  const ui = await openSidebar($)

  expect((await ui.findAll({ type: 'Text' })).map(text => text.text)).toContain(' feat/a')
  await ui.unmount()
})
