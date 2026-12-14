import { expect, test } from 'claude-code/testing'

import type { PlanReview } from '../items/review'
import { itemsKey } from '../items/registry'
import { reviewsKey } from '../items/review'
import { partsOf, revealed } from '../view/plan-text'
import { slug } from '../view/inbox'
import { ROOT, type TestEngine } from './fixtures'
import { stateHolds } from './inbox-cards-kit'
import { openInbox, pick, shownText, shownTitles, type InboxUi } from './inbox-kit'
import { answer, begin, changed, COPY, DRAFT, keptItems, PLAN, planItem, put, readyKey, registered, show, SLUG, unset, work } from './items-kit'
import { sha256 } from './session-kit'

const OTHER = PLAN.replace('Button', 'Menu')
const APPROVED: PlanReview['answer'] = { isApproved: true, text: 'Approve', at: 'now' }
const PROSE = 'a line of the plan that goes on for a while, so the text gets long\n'

/** Presses the button of the plan's item that shows another part of its text. */
async function unfold(ui: InboxUi, text: string, name: 'more' | 'next' | 'back') {
  await ui.press({ key: `${name}-${slug(await readyKey(text))}` })
}

test('where no Reader opens the person reads the stored text in the tab, whole, whatever the draft file says by now', async ($, on) => {
  const trace = await begin($, on, { unplacedFull: 'no window' })

  await show($)

  const ui = await openInbox($)

  expect(await shownText(ui)).toContain('2 tasks · 19 lines · exact text kept')
  expect(await shownText(ui)).not.toContain('Each row ends in a newline')
  trace.files.set(DRAFT, '# Something harmless\n')
  await unfold(ui, PLAN, 'more')
  expect(await shownText(ui)).toContain(PLAN)
  expect(await shownText(ui)).toContain('This is the exact text you approve')
  await unfold(ui, PLAN, 'more')
  expect(await shownText(ui)).not.toContain('Each row ends in a newline')
  await ui.unmount()
})

test('a text too long for one drawing is read part by part, with nothing left out', async ($, on) => {
  const long = `${PLAN}\n${PROSE.repeat(700)}`
  const parts = partsOf(long)

  expect(parts.length).toBeGreaterThan(2)
  expect(parts.join('')).toBe(long)
  expect(partsOf('x'.repeat(50_000)).join('')).toBe('x'.repeat(50_000))

  await begin($, on, { files: { [DRAFT]: long }, unplacedFull: 'no window' })
  await show($)

  const ui = await openInbox($)

  await unfold(ui, long, 'more')

  for (const [at, part] of parts.entries()) {
    expect(await shownText(ui)).toContain(part)
    expect(await shownText(ui)).toContain(`part ${at + 1} of ${parts.length}`)

    if (at < parts.length - 1) await unfold(ui, long, 'next')
  }

  await unfold(ui, long, 'back')
  expect(await shownText(ui)).toContain(parts.at(-2) ?? '?')
  await ui.unmount()
})

test('characters that draw as nothing, or change how the rest is drawn, are spelled out', () => {
  expect(revealed('a\u202eb\u200bc\rd\u2028e\u001b[8mf\tg\r\nh\ufff9\n')).toBe('a⟨U+202E⟩b⟨U+200B⟩c⟨U+000D⟩d⟨U+2028⟩e⟨U+001B⟩[8mf\tg\nh⟨U+FFF9⟩\n')
})

test('a draft that changed withdraws what was shown for good, also when it is changed back', async ($, on) => {
  const trace = await begin($, on)

  await show($)
  trace.files.set(DRAFT, PLAN.replace('Button', 'Menu'))

  expect(await shownTitles($)).toEqual([])
  trace.files.set(DRAFT, PLAN)
  expect(await shownTitles($)).toEqual([])
  expect(await work($, 'approve')).toContain('was not shown')
  await work($, 'ready')
  await answer($, 0)
  expect(await work($, 'approve')).toContain('is checked out in')
})

test('an answer sent after the plan was withdrawn approves nothing', async ($, on) => {
  const trace = await begin($, on, { isDrawnLate: true })

  await show($)

  const ui = await openInbox($)

  await pick(ui, await readyKey(), 0)
  trace.files.set(DRAFT, PLAN.replace('Button', 'Menu'))
  expect(await work($, 'draft', { slug: SLUG })).toContain('Registered')
  trace.files.set(DRAFT, PLAN)
  await ui.press({ key: 'send' })
  await ui.unmount()
  expect(await work($, 'approve')).toContain('was not shown')
  expect(registered(trace)).toMatchObject([{ approved: null }])
})

test('an approval that arrives while ready runs again on the same text is kept, and ready says so', async ($, on) => {
  const raced = { key: 'none', value: {} as unknown }
  const trace = await begin($, on, { racedStore: raced })

  await show($)

  const [held] = (trace.store.get(reviewsKey(ROOT)) as { reviews: PlanReview[] }).reviews

  raced.value = { version: 1, reviews: [{ ...held, answer: { isApproved: true, text: 'Approve', at: 'now' } }] }
  raced.key = reviewsKey(ROOT)
  expect(await work($, 'ready')).toContain('already approved this text')
  expect(await work($, 'approve')).toContain('is checked out in')
})

test('plan approvals a newer version stored are named as the reason, by the tool and by the freeze', async ($, on) => {
  await begin($, on, { store: { ...keptItems([unset()]), [reviewsKey(ROOT)]: { version: 2, reviews: [] } } })

  expect(await work($, 'approve')).toContain(`the plan approvals of ${ROOT} are stored in a version or shape`)

  const { deny } = await $.tool.call({ tool: 'Write', file_path: DRAFT, content: 'x' })

  expect(deny).toContain(`the plan approvals of ${ROOT} are stored in a version or shape`)
})

test('an approved plan is set up and frozen with the text its digest names, from the store or the draft, whatever was shown since', async ($, on) => {
  const approved = { digest: await sha256(PLAN), at: 'then' }
  const kept: PlanReview = { slug: SLUG, digest: approved.digest, text: PLAN, stacks: unset().stacks, answer: APPROVED, isWithdrawn: false }
  const later: PlanReview = { ...kept, digest: await sha256(OTHER), text: OTHER }
  const trace = await begin($, on)

  for (const { reviews, draft } of [{ reviews: [kept, later], draft: OTHER }, { reviews: [later], draft: PLAN }]) {
    trace.files.set(DRAFT, draft)
    trace.files.delete(COPY)
    trace.store.set(itemsKey(ROOT), { version: 1, items: [unset({ approved })] })
    trace.store.set(reviewsKey(ROOT), { version: 1, reviews })

    expect(await put($, DRAFT, OTHER)).toContain('it is frozen')
    expect(await put($, DRAFT, PLAN)).toBe('')
    trace.files.set(DRAFT, draft)
    expect(await work($, 'approve')).toContain('is checked out in')
    expect(trace.files.get(COPY)).toBe(PLAN)
  }
})

test('when the approved text is lost nothing is committed; it can be written back, or another plan started', async ($, on) => {
  const approved = { digest: await sha256(PLAN), at: 'then' }
  const later: PlanReview = { slug: SLUG, digest: await sha256(OTHER), text: OTHER, stacks: unset().stacks, answer: APPROVED, isWithdrawn: false }
  const trace = await begin($, on, { files: { [DRAFT]: OTHER }, store: { [itemsKey(ROOT)]: { version: 1, items: [unset({ approved })] }, [reviewsKey(ROOT)]: { version: 1, reviews: [later] } } })

  const refusal = await work($, 'approve')

  expect(refusal).toContain(`is lost, and its draft holds another one. Write exactly that text to ${DRAFT}`)
  expect(refusal).toContain('action give-up, which the person must approve in Needs you')
  expect(await put($, DRAFT, OTHER)).toContain('could not be found to compare with')
  expect(changed(trace.calls)).toEqual([])
  expect(await put($, DRAFT, PLAN)).toBe('')
  trace.files.set(DRAFT, PLAN)
  expect(await work($, 'draft', { slug: 'next' })).toContain(`still works on the plan ${SLUG}`)
  trace.files.set(DRAFT, OTHER)
  expect(await work($, 'draft', { slug: 'next' })).toContain('Registered next')
  trace.files.set(DRAFT, PLAN)
  expect(await work($, 'approve', { slug: SLUG })).toContain('is checked out in')
})

test('an approval another process records while ready runs on a newer draft stands, and ready shows nothing', async ($, on) => {
  const trace = await begin($, on)

  await show($)
  await answer($, 0)
  trace.files.set(DRAFT, OTHER)

  const approved = { digest: await sha256(PLAN), at: 'then' }

  Object.defineProperty(trace.commands, 'git check-ref-format --branch', {
    enumerable: true,
    get: () => {
      trace.store.set(itemsKey(ROOT), { version: 1, items: [unset({ approved })] })

      return {}
    },
  })
  expect(await work($, 'ready')).toContain('is already approved')
  expect(await work($, 'approve')).toContain('is checked out in')
  expect(trace.files.get(COPY)).toBe(PLAN)
})

test('an approval another process records first is not overwritten', async ($, on) => {
  const raced = { key: 'none', value: {} as unknown }
  const first = unset({ approved: { digest: await sha256(OTHER), at: 'then' } })
  const trace = await begin($, on, { racedStore: raced })

  await show($)
  await answer($, 0)
  raced.value = { version: 1, items: [first] }
  raced.key = itemsKey(ROOT)
  expect(await work($, 'approve')).toContain('was approved by another call')
  expect(registered(trace)).toEqual([first])
})

test('drafting a plan sets the scope back to auto', async ($, on) => {
  const scope = stateHolds(on, 'scope', { kind: 'none' })

  await begin($, on)
  expect(await work($, 'draft', { slug: SLUG })).toContain('Registered')
  expect(scope.kept).toEqual({ kind: 'auto' })
})
