import { expect, test } from 'claude-code/testing'

import { collectInbox } from '../inbox/collect'
import { itemsKey } from '../items/registry'
import { HELD_LINE } from '../view/inbox-card'
import { REQUEST, ROOT, TREE } from './fixtures'
import { askedElsewhere, CONSENT_DETAIL, heldKey, CONSENT_KEY, everyKind, GATE_ROW_KEY, HELD, MANUAL_KEY, OWNER_SCOPE, QUESTION_KEY, SECOND_CONSENT_KEY, SECOND_SCOPE, stateHolds, UNREADABLE_ITEMS } from './inbox-cards-kit'
import { ask, hotkeys, listed, openInbox, openItem, request, shownText, titles } from './inbox-kit'
import { refOf } from '../scope/model'
import { board } from '../state'
import { checkoutAtPath, planIn, REPO_A, REPO_B, setBoard, unreadableScope, watchedPull } from './scope-kit'
import { bandRow, runWork } from './session-kit'

const OWNER_TITLES = ['Approve this plan: CSV export', 'Give up old', '#12 reply: rename it', 'F1 handle leaks', 'GENERAL-18 src/tz.rs:7 decide whether the retry path needs a test', 'Q1 Name the flag?', 'Load on create?', 'Gate blocked on main', 'Ready for your review: 2026-12-12-export', '#12 fix: typo fixed']
const SECOND_TITLES = ['Give up second', 'Ready for your review: 2026-12-01-old']
/** The items of `everyKind` that another session may have to answer. */
const TO_LEAD = ['F1 handle leaks', 'GENERAL-18 src/tz.rs:7 decide whether the retry path needs a test', 'Load on create?', 'Gate blocked on main']
const ANSWERS = 'My answers from the Needs you tab:'
const DRAFTS = [
  { key: CONSENT_KEY, choice: 'Approve', note: '' },
  { key: SECOND_CONSENT_KEY, choice: 'Approve', note: '' },
  { key: QUESTION_KEY, choice: '--tz', note: '' },
]

for (const { work, scope, shown, count } of [
  { work: 'the first', scope: OWNER_SCOPE, shown: OWNER_TITLES, count: OWNER_TITLES.length },
  { work: 'the second', scope: SECOND_SCOPE, shown: SECOND_TITLES, count: SECOND_TITLES.length },
]) {
  test(`with two works that both have items waiting, Needs you shows and counts only those of ${work}`, async ($, on) => {
    const { ui } = await everyKind($, on, {}, { isSecond: true, scope })

    expect(await titles(ui)).toEqual(shown)
    expect(await bandRow($, 200)).toContain(`${count} need you`)
    await ui.unmount()
  })
}

test('what is sent is the answers to the work that is shown, and the drafts of the other work stay', async ($, on) => {
  const store = stateHolds(on, 'drafts', DRAFTS)
  const { trace, ui } = await everyKind($, on, {}, { isSecond: true, scope: SECOND_SCOPE })

  await ui.press({ key: 'send' })
  expect(trace.prompts).toHaveLength(1)
  expect(trace.prompts[0]).toContain(ANSWERS)
  expect(trace.prompts[0]).toContain('Give up second')
  expect(trace.prompts[0]).not.toContain('Give up old')
  expect(trace.prompts[0]).not.toContain('Name the flag?')
  expect(store.kept).toEqual([DRAFTS[0], DRAFTS[2]])
  await ui.unmount()
})

test('letting the agent decide hands over the items of the work that is shown only, and the drafts of the other work stay', async ($, on) => {
  const store = stateHolds(on, 'drafts', DRAFTS)
  const { trace, ui } = await everyKind($, on, {}, { isSecond: true, scope: OWNER_SCOPE })

  await ui.press({ key: 'yolo' })
  expect(trace.prompts).toHaveLength(1)
  expect(trace.prompts[0]).toContain('Name the flag?')
  expect(trace.prompts[0]).not.toContain('Give up second')
  expect(store.kept).toEqual([DRAFTS[1]])
  await ui.unmount()
})

test('discarding drops the drafts of the work that is shown, and the drafts of the other work stay', async ($, on) => {
  const store = stateHolds(on, 'drafts', DRAFTS)
  const { ui } = await everyKind($, on, {}, { isSecond: true, scope: SECOND_SCOPE })

  await ui.press({ key: 'discard' })
  expect(store.kept).toEqual([DRAFTS[0], DRAFTS[2]])
  await ui.unmount()
})

for (const { button, shown, next, sent, kept } of [
  { button: 'send', shown: SECOND_SCOPE, next: OWNER_SCOPE, sent: ['Give up second'], kept: [DRAFTS[0], DRAFTS[2]] },
  { button: 'yolo', shown: OWNER_SCOPE, next: SECOND_SCOPE, sent: ['Give up old'], kept: [DRAFTS[1]] },
  { button: 'discard', shown: SECOND_SCOPE, next: OWNER_SCOPE, sent: [], kept: [DRAFTS[0], DRAFTS[2]] },
]) {
  test(`pressing ${button} takes the work that is shown at the press, and keeps the drafts of the work that is shown right after it`, async ($, on) => {
    const store = stateHolds(on, 'drafts', DRAFTS)
    const scopes = [shown]

    on('state.get', { plugin: 'workflow', key: 'scope' } as object, () => ({ value: { value: scopes.length > 1 ? scopes.shift() : scopes[0], version: 1 } }) as never)

    const { trace, ui } = await everyKind($, on, {}, { isSecond: true })

    scopes.push(next)
    await ui.press({ key: button })
    expect(trace.prompts).toEqual(sent.map(title => expect.stringContaining(title)))
    expect(store.kept).toEqual(kept)
    await ui.unmount()
  })

  test(`pressing ${button} keeps the draft of an item that is not there just now`, async ($, on) => {
    const absent = { key: `${MANUAL_KEY} of a review being written`, choice: null, note: 'add a test' }
    const store = stateHolds(on, 'drafts', [...DRAFTS, absent])
    const { ui } = await everyKind($, on, {}, { isSecond: true, scope: shown })

    await ui.press({ key: button })
    expect(store.kept).toEqual([...kept, absent])
    await ui.unmount()
  })

  test(`pressing ${button} keeps the draft of an item that another session holds, which its card does not show`, async ($, on) => {
    const held = { key: MANUAL_KEY, choice: null, note: 'add a test' }
    const store = stateHolds(on, 'drafts', [held, DRAFTS[0]])
    const { ui } = await everyKind($, on, {}, { holder: 's2', scope: OWNER_SCOPE })

    await ui.press({ key: button })
    expect(store.kept).toEqual([held])
    await ui.unmount()
  })
}

test('a consent about work that another session holds is answerable also while other work is shown', async ($, on) => {
  const { ui } = await everyKind($, on, {}, { holder: 's2', isSecond: true, scope: SECOND_SCOPE })

  expect(await titles(ui)).toEqual(['Give up old', 'Give up second', 'Q1 Name the flag?', 'Ready for your review: 2026-12-01-old'])
  await openItem(ui, CONSENT_KEY)
  expect(await hotkeys(ui)).toEqual(['1: 1 Approve', '2: 2 Leave it as it is', '0: Send'])
  await ui.unmount()
})

for (const { what, key } of [
  { what: 'a review line', key: MANUAL_KEY },
  { what: 'a gate row', key: GATE_ROW_KEY },
]) {
  test(`${what} of work that another session holds says where it is answered, with no key, field or draft, and is never sent`, async ($, on) => {
    stateHolds(on, 'drafts', [{ key, choice: '--tz', note: 'a note' }, { key: CONSENT_KEY, choice: 'Approve', note: '' }])

    const { trace, ui } = await everyKind($, on, {}, { holder: 's2', scope: OWNER_SCOPE })

    await openItem(ui, key)
    expect(await shownText(ui)).toContain(HELD_LINE.elsewhere)
    expect(await shownText(ui)).not.toContain('a note')
    expect(await hotkeys(ui)).toEqual(['0: Send 1'])
    expect(await ui.findAll({ type: 'Input' })).toEqual([])
    await ui.press({ key: 'send' })
    expect(trace.prompts).toHaveLength(1)
    expect(trace.prompts[0]).toContain('Give up old')
    expect(trace.prompts[0]).not.toContain('--tz')
    expect(trace.prompts[0]).not.toContain('a note')
    await ui.unmount()
  })
}

test('a registry that can no longer be read leaves the items with the work they were last read with', async ($, on) => {
  const { trace, ui } = await everyKind($, on, {}, { holder: 's2', scope: OWNER_SCOPE })

  await ui.unmount()
  trace.store.set(itemsKey(ROOT), UNREADABLE_ITEMS)

  const again = await openInbox($)

  expect(trace.toasts).toEqual(expect.arrayContaining([expect.stringMatching(/^Work items could not be loaded: /)]))
  expect(await titles(again)).toEqual(expect.arrayContaining(TO_LEAD))
  await openItem(again, GATE_ROW_KEY)
  expect(await shownText(again)).toContain(HELD_LINE.elsewhere)
  await again.unmount()
})

test('while the registry was never read, what goes to the lead of the work is not answered here, and what this session asked is', async ($, on) => {
  const { trace, ui } = await everyKind($, on, {}, { isUnreadable: true })

  const toLead = (await listed(ui)).filter(({ title }) => TO_LEAD.includes(title))

  expect(toLead).toHaveLength(TO_LEAD.length)

  for (const { id } of toLead) {
    await ui.press({ key: `open-${id}` })
    expect(await shownText(ui)).toContain(HELD_LINE.unknown)
    expect(await ui.findAll({ type: 'Input' })).toEqual([])
  }

  await openItem(ui, QUESTION_KEY)
  expect(await shownText(ui)).not.toContain(HELD_LINE.unknown)
  expect(await hotkeys(ui)).toContain('1: 1 --tz')
  await ui.press({ key: 'yolo' })
  expect(trace.prompts).toHaveLength(1)
  expect(trace.prompts[0]).toContain('Name the flag?')
  expect(trace.prompts[0]).not.toContain('F1')
  expect(trace.prompts[0]).not.toContain('GENERAL-18')
  expect(trace.prompts[0]).not.toContain('Load on create?')
  expect(trace.toasts.filter(toast => toast.startsWith('Work items could not be loaded: '))).toHaveLength(1)
  await ui.unmount()
})

test('the items are answered here again once the registry was read', async ($, on) => {
  const { trace, ui } = await everyKind($, on, {}, { isUnreadable: true, scope: { kind: 'none' } })

  await ui.unmount()
  trace.store.delete(itemsKey(ROOT))

  const again = await openInbox($)

  await openItem(again, GATE_ROW_KEY)
  expect(await shownText(again)).not.toContain(HELD_LINE.unknown)
  expect(await again.findAll({ type: 'Input' })).toHaveLength(1)
  await again.unmount()
})

test('the plan approval and the consent of work that this session holds keep their answers', async ($, on) => {
  const { planKey, ui } = await everyKind($, on, {}, { scope: OWNER_SCOPE })

  await openItem(ui, planKey)
  expect(await shownText(ui)).not.toContain(HELD_LINE.elsewhere)
  expect(await hotkeys(ui)).toEqual(['a: Approve a', 'c: Changes needed c', '0: Send'])
  await openItem(ui, CONSENT_KEY)
  expect(await shownText(ui)).not.toContain(HELD_LINE.elsewhere)
  expect(await hotkeys(ui)).toEqual(['1: 1 Approve', '2: 2 Leave it as it is', '0: Send'])
  await ui.unmount()
})

test('the consent of work that another session holds keeps its answers, and the approval of its plan is asked in that session only', async ($, on) => {
  const { ui } = await everyKind($, on, {}, { holder: 's2', scope: OWNER_SCOPE })

  expect(await titles(ui)).not.toContain('Approve this plan: CSV export')
  await openItem(ui, CONSENT_KEY)
  expect(await shownText(ui)).toContain(CONSENT_DETAIL)
  expect(await shownText(ui)).not.toContain(HELD_LINE.elsewhere)
  expect(await hotkeys(ui)).toEqual(['1: 1 Approve', '2: 2 Leave it as it is', '0: Send'])
  await ui.unmount()
})

test('the person is not notified of the items of other work than the one shown', async ($, on) => {
  const { trace, ui } = await everyKind($, on, {}, { holder: 's2', isSecond: true, scope: SECOND_SCOPE })

  trace.notifications.length = 0
  await askedElsewhere($, trace, 'Q8', 'Which port?')
  await askedElsewhere($, trace, 'Q9', 'Which host?')
  expect(trace.notifications.join('\n')).not.toContain('Which port?')
  expect(trace.notifications.join('\n')).not.toContain('Which host?')
  await ui.unmount()
})

test('the person is notified of an item of the work that is shown', async ($, on) => {
  const { trace, ui } = await everyKind($, on, {}, { holder: 's2', isSecond: true, scope: OWNER_SCOPE })

  trace.notifications.length = 0
  await askedElsewhere($, trace, 'Q8', 'Which port?')
  expect(trace.notifications).toEqual([expect.stringContaining('Which port?')])
  await ui.unmount()
})

test('a question this session asks about a worktree that another session holds is shown, counted and announced with its own work', async ($, on) => {
  const { trace, ui } = await everyKind($, on, {}, { holder: 's2', isSecond: true, scope: SECOND_SCOPE })
  const before = await titles(ui)

  await ui.unmount()
  trace.notifications.length = 0
  await ask($, 'Which port?', { worktree: TREE })

  const again = await openInbox($)

  expect(await titles(again)).toContain('Q2 Which port?')
  expect(await bandRow($, 200)).toContain(`${before.length + 1} need you`)
  expect(trace.notifications).toEqual([expect.stringContaining('Which port?')])
  await again.unmount()
})

test('a scope that cannot be read is told once in a toast, and the notice still goes out', async ($, on) => {
  unreadableScope(on, 'the store is gone')

  const { trace, ui } = await everyKind($, on)

  await ask($, 'Which port?')
  expect(trace.toasts.filter(toast => toast.startsWith('The scope could not be read'))).toHaveLength(1)
  expect(trace.notifications).toEqual(expect.arrayContaining([expect.stringContaining('Which port?')]))
  await ui.unmount()
})

test('a question this session asked itself is answered here, also when another session holds its work', async ($, on) => {
  const { ui } = await everyKind($, on, { isFocused: true }, { holder: 's2', scope: OWNER_SCOPE })

  await openItem(ui, QUESTION_KEY)
  expect(await shownText(ui)).not.toContain(HELD_LINE.elsewhere)
  expect(await hotkeys(ui)).toContain('1: 1 --tz')
  expect(await shownText(ui)).toContain(': choose')
  await ui.unmount()
})

test('a question this session asked is answered here after a refresh when the write that kept it as asked was refused, also when another session holds its work', async ($, on) => {
  on('state.set', { plugin: 'workflow', key: 'asked' } as object, () => ({ deny: 'asked is locked' }))

  const { ui } = await everyKind($, on, { isFocused: true }, { holder: 's2', scope: OWNER_SCOPE })

  await runWork($, 'inbox')
  await runWork($, 'inbox')
  await openItem(ui, QUESTION_KEY)
  expect(await shownText(ui)).not.toContain(HELD_LINE.elsewhere)
  expect(await hotkeys(ui)).toContain('1: 1 --tz')
  await ui.unmount()
})

test('a question whose asker is unknown counts as another session\'s when the work is', async ($, on) => {
  on('state.get', { plugin: 'workflow', key: 'asked' } as object, () => ({ value: { value: [], version: 1 } }))
  on('state.set', { plugin: 'workflow', key: 'asked' } as object, () => ({ value: { isSet: true as const, version: 2 } }))

  const { ui } = await everyKind($, on, { isFocused: true }, { holder: 's2', scope: OWNER_SCOPE })

  await openItem(ui, QUESTION_KEY)
  expect(await shownText(ui)).toContain(HELD_LINE.elsewhere)
  expect(await hotkeys(ui)).not.toContain('1: 1 --tz')
  expect(await shownText(ui)).not.toContain(': choose')
  await ui.unmount()
})

test('a pending reply of the watch is answerable also when another session holds the work of its branch', async ($, on) => {
  const { ui } = await everyKind($, on, {}, { holder: 's2', scope: OWNER_SCOPE })
  const reply = await heldKey(HELD)

  await openItem(ui, reply)
  expect(await shownText(ui)).not.toContain(HELD_LINE.elsewhere)
  expect(await hotkeys(ui)).toEqual(['1: 1 Approve', '2: 2 Skip', '0: Send'])
  await ui.unmount()
})

test('showing other work announces nothing that waited in it before, and an item that comes after is announced once', async ($, on) => {
  const shown = { scope: SECOND_SCOPE }

  on('state.get', { plugin: 'workflow', key: 'scope' } as object, () => ({ value: { value: shown.scope, version: 1 } }))

  const { trace, ui } = await everyKind($, on, {}, { holder: 's2', isSecond: true })

  trace.notifications.length = 0
  await askedElsewhere($, trace, 'Q8', 'Which port?')
  expect(trace.notifications).toEqual([])
  shown.scope = OWNER_SCOPE
  await askedElsewhere($, trace, 'Q9', 'Which host?')
  expect(trace.notifications).toEqual([expect.stringContaining('Which host?')])
  await ui.unmount()
})

for (const { whose, setup } of [
  { whose: 'another session holds', setup: { holder: 's2', isSecond: true, scope: SECOND_SCOPE } },
  { whose: 'no work holds', setup: { isOwnerGone: true, isSecond: true, scope: SECOND_SCOPE } },
]) {
  test(`a pending reply of the watch on a branch that ${whose} is announced once, and stays out of the work that is shown`, async ($, on) => {
    const { trace, ui } = await everyKind($, on, {}, setup)

    await ui.unmount()
    trace.notifications.length = 0
    trace.files.set(REQUEST, request([], [HELD, { ...HELD, id: 'inline:10', summary: 'split it' }]))

    const again = await openInbox($)

    expect(trace.notifications).toEqual([expect.stringContaining('#12 reply: split it')])
    expect((await titles(again)).join('\n')).not.toContain('split it')
    await again.unmount()
    await openInbox($).then(last => last.unmount())
    expect(trace.notifications).toHaveLength(1)
  })
}

test('a pending reply of the watch belongs to the work whose checkout the pull request names, also when works of two repositories hold a branch of that name', () => {
  const app = planIn('x', '/w/app-x', REPO_A)
  const other = planIn('x', '/w/other-x', REPO_B)
  const reply = { number: 2, id: null, kind: 'reply', summary: 'rename it', draft: null, files: [], digest: 'd' }

  setBoard([app, other], [checkoutAtPath('/w/app-x', REPO_A, 'feat/x'), checkoutAtPath('/w/other-x', REPO_B, 'feat/x')])
  board.watch = { pulls: [watchedPull(1, { branch: 'feat/x', worktree: '/w/app-x' }), watchedPull(2, { branch: 'feat/x', worktree: '/w/other-x' })], pending: 1, items: [reply], done: [], problems: [] }

  expect(collectInbox({ next: 1, open: [] }).find(item => item.kind === 'approval')?.work).toEqual(refOf(other))
})
