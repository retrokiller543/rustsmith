import { expect, test } from 'claude-code/testing'

import type { GateState } from '../records'
import { cellsOf } from '../view/cells'
import { drawReview, type ReviewView } from '../view/review'
import { LIMITS, planReview } from '../view/review-plan'
import { drawingPane } from './drawing-kit'
import { row } from './gate-kit'
import { type TestEngine, type TestOn } from './fixtures'
import { checkoutOf, gated, noted, result, reviewed, viewOf } from './review-kit'
import { labels, texts } from './session-kit'
import { onPressOf } from './view-card-kit'

const WIDTHS = [48, 24]
const WORKTREE = '/work/app/tasks'
const OPEN_STATES: GateState[] = ['ledger', 'fixing', 'verifying']
const CLOSED_STATES: GateState[] = ['pass', 'blocked']
const PASSED = Array.from({ length: 12 }, (_, at) => result({ id: `RUST-${at}`, status: 'pass' }))
const FAILING = reviewed([...PASSED, result(), result({ id: 'RUST-31' }), result({ id: 'GENERAL-6' }), result({ id: 'GENERAL-7', status: 'manual' })])

/** The key of a finding of the checkout `tasks`. */
function at(id: string, file = 'io.rs', line = 41): string {
  return `review:${WORKTREE}:${id}:${file}:${line}`
}

/** What a test says of the drawing: its width, the view's other parts, and the texts of the open finding as Markdown by id. */
type Drawing = { columns?: number; view?: Partial<ReviewView>; markdown?: Record<string, string> }

/** A pane that draws the tab of the checkouts it is given, as many times as a test wants. */
function scene($: TestEngine, on: TestOn) {
  const pane = drawingPane($, on)

  return {
    /** Draws the tab of these checkouts; the mounted tab, what its controls were pressed for, and a press of the control with a key, which fails when none is drawn. */
    draw: async (checkouts: Parameters<typeof viewOf>[0], { columns = 48, view = {}, markdown = {} }: Drawing = {}) => {
      const { actions, pressed } = noted()
      let tree: unknown
      const ui = await pane.draw(columns, elements => {
        const written = new Map(Object.entries(markdown).map(([id, text]) => [id, elements.Markdown({ key: `markdown-${id}`, text })]))

        tree = drawReview(elements, viewOf(checkouts, { texts: written, ...view }, columns), actions)

        return tree
      })
      const press = (key: string) => (onPressOf(tree, key) ?? (() => Promise.reject(new Error(`no control keyed ${key} is drawn`))))()

      return { ui, pressed, press }
    },
  }
}

/** A mounted tab. */
type Mounted = Awaited<ReturnType<ReturnType<typeof scene>['draw']>>['ui']

/** The text of each chip drawn on the mounted tab, in order. */
async function chips(ui: Mounted): Promise<string[]> {
  return (await ui.findAll({ type: 'Text' })).filter(text => text.props.inverse === true).map(text => text.text.trim())
}

/** Whether the tab drew a text that starts with this one. */
async function drewStart(ui: Mounted, start: string): Promise<boolean> {
  return (await texts(ui)).some(text => text.startsWith(start))
}

test('a verdict card has the chips of review and gate, the split bar with its tally, the counts, the scope with its age and both buttons', async ($, on) => {
  const { ui } = await scene($, on).draw([checkoutOf({ review: FAILING, gate: gated([], 'blocked') })])

  expect((await chips(ui)).slice(0, 2)).toEqual(['REVIEW FAIL', 'GATE BLOCKED'])
  expect((await ui.findAll({ type: 'Text', text: /^━+$/ })).map(bar => [bar.text.length, bar.props.color])).toEqual([[24, 'success'], [6, 'error'], [2, 'warning']])
  expect(await texts(ui)).toEqual(expect.arrayContaining([' 12/16', '12 pass · 3 fail · 1 manual', 'src/ · reviewed 3m ago', '12 rules passed']))
  expect(await labels(ui)).toEqual(expect.arrayContaining(['Run again', 'Open gate']))
  expect((await ui.find({ key: `run-${WORKTREE}` }))?.props.variant).toBe('primary')
  await ui.unmount()
})

test('the verdict card is marked stale when the review or the gate is, and not when both are current or unknown', async ($, on) => {
  const { draw } = scene($, on)
  const cases = [
    { review: reviewed([result()], { freshness: 'stale' as const }), gate: gated([]) },
    { review: reviewed([result()]), gate: gated([], 'fixing', { freshness: 'stale' }) },
    { review: reviewed([result()]), gate: gated([], 'fixing', { freshness: 'unknown' }) },
  ]
  const marked: boolean[] = []

  for (const records of cases) {
    const { ui } = await draw([checkoutOf(records)])

    marked.push((await chips(ui)).includes('STALE'))
    await ui.unmount()
  }

  expect(marked).toEqual([true, true, false])
})

test('Open gate is offered while no gate is open, and neither Run again nor Open gate runs anything: each only tells the lead what was asked', async ($, on) => {
  const { draw } = scene($, on)
  const offered: boolean[] = []
  const states = [...OPEN_STATES, ...CLOSED_STATES, null]

  for (const state of states) {
    const { ui } = await draw([checkoutOf({ review: reviewed([result()]), gate: state === null ? null : gated([], state) })])

    offered.push((await labels(ui)).includes('Open gate'))
    await ui.unmount()
  }

  const { ui, pressed, press } = await draw([checkoutOf({ review: reviewed([result()]), gate: gated([], 'pass') })])

  await press(`run-${WORKTREE}`)
  await press(`gate-${WORKTREE}`)
  expect(offered).toEqual([false, false, false, true, true, true])
  expect(pressed).toEqual([
    ['tell', { kind: 'run-review', branch: 'tasks', worktree: WORKTREE }],
    ['tell', { kind: 'open-gate', branch: 'tasks', worktree: WORKTREE }],
  ])
  await ui.unmount()
})

test('a checkout with only a gate has no review chip, no bar and no verdict counts, says so, and offers a first review', async ($, on) => {
  const { ui } = await scene($, on).draw([checkoutOf({ gate: gated([row({ id: 'F1', disposition: 'open' })]) })])

  expect(await chips(ui)).toEqual(['GATE FIXING', 'GATE'])
  expect(await ui.find({ type: 'Text', text: /^[━─]+$/ })).toBeUndefined()
  expect(await texts(ui)).toEqual(expect.arrayContaining(['no review yet', 'code gate for #59 · 1m ago']))
  expect(await labels(ui)).toEqual(['Run review', 'F1'])
  await ui.unmount()
})

test('a review with no findings says that nothing was reported, draws an empty bar and no findings section', async ($, on) => {
  const { ui } = await scene($, on).draw([checkoutOf({ review: reviewed([], { verdict: 'empty' }) })])

  expect(await chips(ui)).toEqual(['REVIEW EMPTY'])
  expect(await texts(ui)).toEqual(expect.arrayContaining(['no rule or tool reported anything']))
  expect(await drewStart(ui, 'FINDINGS')).toBe(false)
  expect(await drewStart(ui, 'GATE')).toBe(false)
  await ui.unmount()
})

test('a checkout on a detached HEAD is named so and asks the lead without a branch', async ($, on) => {
  const { ui, pressed, press } = await scene($, on).draw([checkoutOf({ review: reviewed([result()]) }, { branch: null })])

  await press(`run-${WORKTREE}`)
  expect(await texts(ui)).toContain('(detached HEAD)')
  expect(pressed).toEqual([['tell', { kind: 'run-review', branch: null, worktree: WORKTREE }]])
  await ui.unmount()
})

test('a tool that failed to run is a card of its own, with the tool named and no place', async ($, on) => {
  const { ui } = await scene($, on).draw([checkoutOf({ review: reviewed([result()], { failedTools: ['clippy'] }) })])

  expect(await chips(ui)).toContain('NOT RUN')
  expect(await texts(ui)).toEqual(expect.arrayContaining(['clippy', 'failed to run']))
  expect(await drewStart(ui, 'FINDINGS · 2 ')).toBe(true)
  await ui.unmount()
})

test('the open finding shows its summary, its text as Markdown and its place as a link; the others are a chip, a place and one line, with nothing drawn as Markdown', async ($, on) => {
  const opened = result({ summary: 'Unwrap on a fallible read', text: 'It panics.\n\n- use `?` instead' })
  const folded = result({ id: 'RUST-31', file: 'tasks.rs', line: 88, summary: 'Blocking call inside async fn', text: 'Never block.' })
  const { ui } = await scene($, on).draw([checkoutOf({ review: reviewed([opened, folded]) })], { markdown: { [`body-${at('GENERAL-12')}`]: opened.text } })

  expect((await ui.find({ key: `card-${at('GENERAL-12')}` }))?.props.borderStyle).toBe('bold')
  expect((await ui.find({ key: `card-${at('RUST-31', 'tasks.rs', 88)}` }))?.props.borderStyle).toBe('round')
  expect((await ui.find({ type: 'Text', text: 'Unwrap on a fallible read' }))?.props.bold).toBe(true)
  expect((await ui.find({ type: 'Link' }))?.props).toMatchObject({ label: 'io.rs:41', href: `file://${WORKTREE}/io.rs` })
  expect((await ui.findAll({ type: 'Markdown' })).map(markdown => markdown.props.text)).toEqual([opened.text])
  expect(await texts(ui)).toEqual(expect.arrayContaining(['tasks.rs:88', 'Blocking call inside async fn']))
  expect(await texts(ui)).not.toContain('Never block.')
  await ui.unmount()
})

test('pressing a folded finding asks to open it', async ($, on) => {
  const { ui, pressed, press } = await scene($, on).draw([checkoutOf({ review: reviewed([result(), result({ id: 'RUST-31' })]) })])

  await press(at('RUST-31'))
  expect(pressed).toEqual([['open', at('RUST-31')]])
  await ui.unmount()
})

test('a text of several parts says which part it shows and turns by Back and Next', async ($, on) => {
  const long = result({ text: 'It names the zone of a time.\n'.repeat(1500) })
  const key = at('GENERAL-12')
  const checkouts = [checkoutOf({ review: reviewed([long]) })]
  const { draw } = scene($, on)
  const first = await draw(checkouts, { markdown: { [`body-${key}`]: 'part' } })
  const start = [await texts(first.ui), await labels(first.ui)]

  await first.ui.unmount()

  const second = await draw(checkouts, { view: { parts: { [key]: 1 } }, markdown: { [`body-${key}`]: 'part' } })

  expect(start[0]).toContain('part 1 of 3')
  expect(start[1]).toEqual(['Run again', 'Open gate', 'Next'])
  expect(await texts(second.ui)).toContain('part 2 of 3')
  expect(await labels(second.ui)).toEqual(['Run again', 'Open gate', 'Back', 'Next'])
  await second.press(`back-${key}`)
  await second.press(`next-${key}`)
  expect(second.pressed).toEqual([['turn', key, 0], ['turn', key, 2]])
  await second.ui.unmount()
})

test('only the findings that fit the limit are drawn, and the rest are counted', async ($, on) => {
  const many = Array.from({ length: LIMITS.rows + 7 }, (_, line) => result({ line }))
  const { ui } = await scene($, on).draw([checkoutOf({ review: reviewed(many) })])
  const folded = (await ui.findAll({ type: 'Button' })).filter(button => button.key?.startsWith('review:'))

  expect(folded).toHaveLength(LIMITS.rows - 1)
  expect(await texts(ui)).toContain(`7 more not shown, ${LIMITS.rows} are drawn in all`)
  await ui.unmount()
})

test('only the reviewed checkouts that fit the limit are drawn, and the rest and the unreviewed branches are counted', async ($, on) => {
  const reviews = Array.from({ length: LIMITS.blocks + 2 }, (_, index) => checkoutOf({ review: reviewed([]) }, { path: `/work/app/b${index}`, branch: `b${index}` }))
  const bare = Array.from({ length: LIMITS.names + 3 }, (_, index) => checkoutOf({}, { path: `/work/app/n${index}`, branch: `n${index}` }))
  const { ui } = await scene($, on).draw([...reviews, ...bare])
  const blocks = (await ui.findAll({ type: 'Box' })).filter(box => box.key?.startsWith('review-'))

  expect(blocks).toHaveLength(LIMITS.blocks)
  expect(await texts(ui)).toEqual(expect.arrayContaining(['2 more branches with a review not shown', 'Not reviewed: n0, n1, n2, n3, n4, n5, n6, n7 and 3 more']))
  await ui.unmount()
})

test('a gate row that waits has a way to its card in Needs you only when it has one, and a row that does not wait has none', async ($, on) => {
  const waiting = row({ id: 'F2', finding: 'retry path has no test', reason: 'no harness yet', disposition: 'needs-decision' })
  const unresolved = row({ id: 'F3', finding: 'the fix did not hold', disposition: 'fixed', verification: 'not-addressed' })
  const rowKey = `review:${WORKTREE}:gate:F2`
  const checkouts = [checkoutOf({ review: reviewed([]), gate: gated([waiting, unresolved]) })]
  const { draw } = scene($, on)
  const answers = async (ui: Mounted) => (await ui.findAll({ type: 'Button' })).filter(button => button.key?.startsWith('answer-'))
  const unlinked = await draw(checkouts)
  const without = await answers(unlinked.ui)

  await unlinked.ui.unmount()

  const linked = await draw(checkouts, { view: { waits: new Set([rowKey]) } })

  expect(await texts(linked.ui)).toEqual(expect.arrayContaining(['retry path has no test', 'no harness yet', 'the fix did not hold', 'not-addressed']))
  expect([without.length, (await answers(linked.ui)).length]).toEqual([0, 1])
  await linked.press(`answer-${rowKey}`)
  expect(linked.pressed).toEqual([['answer', rowKey]])
  await linked.ui.unmount()
})

test('an open manual finding that waits in Needs you links to it and has no field of its own to answer in', async ($, on) => {
  const manual = result({ status: 'manual', text: 'Check the doc comment.' })
  const { ui, pressed, press } = await scene($, on).draw([checkoutOf({ review: reviewed([manual]) })], { view: { waits: new Set([at('GENERAL-12')]) } })

  await press(`answer-${at('GENERAL-12')}`)
  expect(pressed).toEqual([['answer', at('GENERAL-12')]])
  expect(await ui.find({ type: 'Input' })).toBeUndefined()
  await ui.unmount()
})

test('no review at all is one line that says what to run', async ($, on) => {
  const { ui } = await scene($, on).draw([checkoutOf({})])

  expect(await texts(ui)).toEqual(['No worktree has a review yet. Run workflow:review or workflow:review-gate.'])
  await ui.unmount()
})

test('when Needs you cannot be read the tab says why and still draws the reviews', async ($, on) => {
  const { ui } = await scene($, on).draw([checkoutOf({ review: reviewed([result()]) })], { view: { unread: 'the store is down' } })

  expect(await drewStart(ui, 'Needs you could not be read: the store is down')).toBe(true)
  expect(await chips(ui)).toContain('REVIEW FAIL')
  await ui.unmount()
})

test('a finding whose id or line holds an invisible or control character draws them as marks, and a very long id is cut', async ($, on) => {
  const hostile = result({ id: `GENERAL-1\u202E${'x'.repeat(500)}`, summary: 'one\u0007two\nthree' })
  const { ui } = await scene($, on).draw([checkoutOf({ review: reviewed([hostile]) }, { branch: 'feat/\u202Ex' })])

  expect(await texts(ui)).toContain('feat/⟨U+202E⟩x')
  expect((await texts(ui)).every(text => cellsOf(text) <= 100)).toBe(true)
  expect((await texts(ui)).some(text => text.includes('\u202E') || text.includes('\u0007'))).toBe(false)
  await ui.unmount()
})

for (const columns of WIDTHS) {
  test(`at ${columns} columns every line of the tab takes at most the pane's cells, and the cards, chips and buttons are all there`, async ($, on) => {
    const long = result({ id: 'RUST-31', summary: 'A summary that is longer than the narrow card can hold on one line', text: 'The text goes on.' })
    const { ui } = await scene($, on).draw([checkoutOf({ review: reviewed([result(), long], { failedTools: ['clippy'] }), gate: gated([row({ id: 'F2', finding: 'retry path has no test', disposition: 'needs-decision' })], 'blocked') })], { columns })

    expect((await texts(ui)).filter(text => !/^━+$/.test(text)).map(text => cellsOf(text)).filter(cells => cells > columns)).toEqual([])
    expect(await chips(ui)).toEqual(expect.arrayContaining(['REVIEW FAIL', 'GATE BLOCKED', 'NOT RUN']))
    expect(await labels(ui)).toEqual(expect.arrayContaining(['Run again']))
    await ui.unmount()
  })
}

test('a review whose results are all not applicable says how many, and one with only a tool that failed says so', async ($, on) => {
  const { draw } = scene($, on)
  const { ui } = await draw([checkoutOf({ review: reviewed([result({ status: 'not-applicable' }), result({ status: 'not-applicable' }), result({ status: 'not-applicable' })], { verdict: 'clear' }) })])

  expect(await texts(ui)).toContain('3 not applicable')
  await ui.unmount()

  const failed = await draw([checkoutOf({ review: reviewed([], { verdict: 'failing', failedTools: ['clippy'] }) }, { path: '/work/app/other' })])

  expect(await texts(failed.ui)).toContain('1 tool failed to run')
  await failed.ui.unmount()
})

test('a review with results that none counts and no tool says that no rule applied', async ($, on) => {
  const { ui } = await scene($, on).draw([checkoutOf({ review: reviewed([result({ status: 'not-applicable' })].slice(1), { verdict: 'clear' }) })])

  expect(await texts(ui)).toContain('no rule applied')
  await ui.unmount()
})

test('a record with no readable time leaves out the word and the separator before it', async ($, on) => {
  const { draw } = scene($, on)
  const review = await draw([checkoutOf({ review: reviewed([result()], { at: 'not a time' }) })])

  expect(await texts(review.ui)).toContain('src/')
  await review.ui.unmount()

  const gate = await draw([checkoutOf({ gate: gated([row({ id: 'F1', disposition: 'open' })], 'fixing', { at: 'not a time' }) })])

  expect(await texts(gate.ui)).toContain('code gate for #59')
  await gate.ui.unmount()
})

test('the first review of a checkout asks the lead without the word again, a later one with it', async ($, on) => {
  const { draw } = scene($, on)
  const first = await draw([checkoutOf({ gate: gated([]) })])

  await first.press(`run-${WORKTREE}`)
  expect(first.pressed).toEqual([['tell', { kind: 'first-review', branch: 'tasks', worktree: WORKTREE }]])
  await first.ui.unmount()

  const later = await draw([checkoutOf({ review: reviewed([result()]) })])

  await later.press(`run-${WORKTREE}`)
  expect(later.pressed).toEqual([['tell', { kind: 'run-review', branch: 'tasks', worktree: WORKTREE }]])
  await later.ui.unmount()
})

test('a finding with no summary and no text draws no empty line when it is open', async ($, on) => {
  const { ui } = await scene($, on).draw([checkoutOf({ review: reviewed([result()]) })])

  expect((await ui.findAll({ type: 'Text' })).filter(text => text.text.trim() === '')).toEqual([])
  await ui.unmount()
})

test('a gate row with no finding draws only its reason', async ($, on) => {
  const { ui } = await scene($, on).draw([checkoutOf({ gate: gated([row({ id: 'F1', finding: '', reason: 'out of scope', disposition: 'open' })]) })])

  expect(await texts(ui)).toContain('out of scope')
  expect((await ui.findAll({ type: 'Text' })).filter(text => text.text.trim() === '')).toEqual([])
  await ui.unmount()
})

test('a finding whose key equals the key of a gate row keeps it, and every key of the plan is unique', () => {
  const clash = checkoutOf({ review: reviewed([result({ id: 'gate', file: 'a', line: 1 })]), gate: gated([row({ id: 'a:1', disposition: 'open' })]) })
  const [block] = planReview([clash]).blocks
  const keys = [...(block?.findings ?? []).map(({ key }) => key), ...(block?.rows ?? []).map(({ key }) => key)]

  expect(keys).toEqual([`review:${WORKTREE}:gate:a:1`, `review:${WORKTREE}:gate:a:1-2`])
})

test('the number a repeated key takes is never the key of a gate row', () => {
  const again = result({ id: 'gate', file: 'a', line: 1 })
  const [block] = planReview([checkoutOf({ review: reviewed([again, again]), gate: gated([row({ id: 'a:1-2', disposition: 'open' })]) })]).blocks
  const keys = [...(block?.findings ?? []).map(({ key }) => key), ...(block?.rows ?? []).map(({ key }) => key)]

  expect(new Set(keys).size).toBe(3)
})

test('an open gate row with only a reason, and one with no text at all, draw no empty line', async ($, on) => {
  const { draw } = scene($, on)
  const reasonKey = `review:${WORKTREE}:gate:F1`
  const only = await draw([checkoutOf({ gate: gated([row({ id: 'F1', finding: '', reason: 'out of scope', disposition: 'open' })]) })], { view: { open: reasonKey }, markdown: { [`reason-${reasonKey}`]: 'out of scope' } })

  expect((await only.ui.findAll({ type: 'Markdown' })).map(markdown => markdown.props.text)).toEqual(['out of scope'])
  expect((await only.ui.findAll({ type: 'Text' })).filter(text => text.text.trim() === '')).toEqual([])
  await only.ui.unmount()

  const none = await draw([checkoutOf({ gate: gated([row({ id: 'F1', disposition: 'open' })]) })], { view: { open: reasonKey } })

  expect(await none.ui.findAll({ type: 'Markdown' })).toEqual([])
  expect((await none.ui.findAll({ type: 'Text' })).filter(text => text.text.trim() === '')).toEqual([])
  await none.ui.unmount()
})

test('pressing a folded gate row asks to open it, and the way to Needs you stays outside the pressable part', async ($, on) => {
  const key = `review:${WORKTREE}:gate:F2`
  const { ui, pressed, press } = await scene($, on).draw([checkoutOf({ gate: gated([row({ id: 'F2', finding: 'retry path has no test', disposition: 'needs-decision' })]) })], { view: { waits: new Set([key]) } })

  await press(key)
  await press(`answer-${key}`)
  expect(pressed).toEqual([['open', key], ['answer', key]])
  await ui.unmount()
})
