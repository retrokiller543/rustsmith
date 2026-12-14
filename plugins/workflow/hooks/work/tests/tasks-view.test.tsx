import { expect, test } from 'claude-code/testing'

import { actionsOn } from '../tasks/pane'
import { cellsOf } from '../view/cells'
import { LOOK, STATUSES, rowTexts, type Row } from '../view/task-row'
import { BOTTOM, FOLDER, SLUG } from './items-kit'
import { gate, REGISTERED, registeredPlan, start, tick, UPPER_FOLDER } from './registered-kit'
import { ROOT } from './fixtures'
import { gateRow } from './status-kit'
import { texts } from './session-kit'
import { openAt, row } from './tasks-tab-kit'
import { keptItems } from './items-kit'

const HEAD = REGISTERED.split('## Tasks')[0] ?? ''
const FOLD_KEY = `fold-plan-${SLUG}-${BOTTOM}`
const ALL = ['T1', 'T2', 'T3', 'T4', 'T5']

/** The text of a plan with these task lines under the stacks of `REGISTERED`. */
function planWith(...tasks: string[]): string {
  return `${HEAD}## Tasks\n\n${tasks.join('\n')}\n`
}

/** A task line of the plan. */
function line(id: string, title: string, extra = ''): string {
  return `- [ ] **${id} — ${title}** — ${extra}done when: x`
}

/** A row as the tab draws it, with this task. */
function rowOf(title: string, status: Row['status'] = 'working', waits: string[] = []): Row {
  return { task: { id: 'T1', title, done: false, tier: 'standard', dependsOn: [], parent: null }, status, waits, run: null, fixes: [], key: 'k', indent: '    ', isDim: false }
}

test('the six marks differ without colour, and the legend draws each with its word', async ($, on) => {
  await start($, on, registeredPlan())

  const ui = await openAt($, 48)

  expect(new Set(STATUSES.map(status => LOOK[status].mark)).size).toBe(6)
  expect((await texts(ui)).slice(0, 6)).toEqual(['○ not started', '● working', '◑ built', '◎ reviewing', '↻ fixing', '✓ complete'])
  expect((await ui.find({ type: 'Text', text: /^↻ fixing$/ }))?.props.color).toBe('error')
  await ui.unmount()
})

test('a branch whose tasks are all complete is one line with its count, and a press unfolds it and folds it again', async ($, on) => {
  await start($, on, registeredPlan(), { gates: [gate(FOLDER, BOTTOM, 'pass')] }, { bottom: tick(REGISTERED, 'T1', 'T3') })

  const ui = await openAt($, 48)

  expect(await texts(ui)).toEqual(expect.arrayContaining(['▸ ', BOTTOM, '✓ 2/2']))
  expect(await texts(ui)).not.toContain('T1 Writer')
  await ui.press({ key: FOLD_KEY })
  expect(await texts(ui)).toEqual(expect.arrayContaining(['T1 Writer', '▾ ']))
  await ui.press({ key: FOLD_KEY })
  expect(await texts(ui)).not.toContain('T1 Writer')
  await ui.unmount()
})

test('a branch with a task that is not complete is never folded', async ($, on) => {
  await start($, on, registeredPlan(), { gates: [gate(FOLDER, BOTTOM, 'pass')] }, { bottom: tick(REGISTERED, 'T1') })

  const ui = await openAt($, 48)

  expect(await row(ui, 'T1')).toBe('✓ T1 Writer complete')
  expect(await ui.find({ key: FOLD_KEY })).toBeUndefined()
  await ui.unmount()
})

test('a fixing row names the open gate rows in its files, not settled rows, rows of other files or rows without a file', async ($, on) => {
  const rows = [
    gateRow('F1', 'a.ts', 'open'),
    { ...gateRow('F2', 'src/a.ts', 'needs-decision'), rule: 'RUST-31' },
    { ...gateRow('F3', 'a.ts', 'fixed'), rule: 'GENERAL-9', verification: 'resolved' },
    { ...gateRow('F4', 'b.ts', 'open'), rule: 'GENERAL-12' },
    { ...gateRow('F5', 'a.ts', 'open'), rule: null, file: null },
  ]

  await start($, on, registeredPlan(), { gates: [gate(FOLDER, BOTTOM, 'fixing', { rows })] }, { bottom: tick(REGISTERED, 'T1') })

  const ui = await openAt($, 130)
  const drawn = await texts(ui)

  expect(await row(ui, 'T1')).toBe('↻ T1 Writer fixing')
  expect(drawn.map(text => text.trim())).toContain('gate: GENERAL-1, RUST-31')
  expect(drawn.filter(text => text.includes('gate:'))).toHaveLength(1)
  await ui.unmount()
})

test('a fixing row names no gate row when none is open in its files', async ($, on) => {
  await start($, on, registeredPlan(), { gates: [gate(FOLDER, BOTTOM, 'fixing', { rows: [gateRow('F4', 'zzz.ts', 'open')] })] }, { bottom: tick(REGISTERED, 'T1') })

  const ui = await openAt($, 130)

  expect((await texts(ui)).some(text => text.includes('gate:'))).toBe(false)
  await ui.unmount()
})

test('the waves follow the tasks with what is complete in each, and say nothing of what starts next', async ($, on) => {
  await start($, on, registeredPlan(), { gates: [gate(FOLDER, BOTTOM, 'pass')] }, { bottom: tick(REGISTERED, 'T1', 'T3') })

  const ui = await openAt($, 130)
  const drawn = await texts(ui)
  const at = drawn.findIndex(text => text.startsWith('WAVES'))

  expect(drawn.slice(at + 1, at + 9)).toEqual(['1 ', '○ ', 'T1 T5 T4', '   1/3 complete', '2 ', '○ ', 'T3 T2', '   1/2 complete'])
  expect(drawn.slice(at).some(text => /start|next/i.test(text))).toBe(false)
  expect(drawn.findIndex(text => text.startsWith('REVIEW'))).toBeGreaterThan(at)
  await ui.unmount()
})

test('a plan whose tasks are all complete folds every branch and says all complete in every wave', async ($, on) => {
  const all = tick(REGISTERED, ...ALL)

  await start($, on, registeredPlan(UPPER_FOLDER), { merged: all }, { bottom: all, upper: all, draft: all })

  const ui = await openAt($, 48)
  const drawn = await texts(ui)

  expect(drawn).toContain(' 5/5 complete')
  expect(drawn.filter(text => text.startsWith('✓ ') && /\d\/\d$/.test(text))).toEqual(['✓ 2/2', '✓ 1/1', '✓ 1/1'])
  expect(drawn.filter(text => text === '   all complete')).toHaveLength(2)
  await ui.unmount()
})

test('a plan without tasks says so and counts none', async ($, on) => {
  await start($, on, registeredPlan(), {}, { bottom: planWith(), draft: planWith() })

  const ui = await openAt($, 48)
  const drawn = await texts(ui)

  expect(drawn).toEqual(expect.arrayContaining([' 0/0 complete', 'This plan has no tasks.']))
  expect(drawn.some(text => text.startsWith('WAVES'))).toBe(false)
  await ui.unmount()
})

test('a plan without stacks draws its tasks with no branch line and no No branch heading', async ($, on) => {
  await start($, on, { ...registeredPlan(), stacks: [] })

  const ui = await openAt($, 48)
  const drawn = await texts(ui)

  expect(await row(ui, 'T1')).toBe('○ T1 Writer not started')
  expect(drawn).not.toContain('No branch')
  expect(drawn.some(text => text.startsWith('Stack'))).toBe(false)
  expect(drawn).toContain('no branches yet')
  await ui.unmount()
})

test('a task no branch holds is drawn under No branch', async ($, on) => {
  await start($, on, registeredPlan())

  const ui = await openAt($, 48)
  const drawn = await texts(ui)

  expect(drawn).toContain('No branch')
  expect(drawn.indexOf('No branch')).toBeLessThan(drawn.findIndex(text => text === 'T4 Probe'))
  await ui.unmount()
})

test('tasks that wait on each other in a circle are drawn, in a last wave together', async ($, on) => {
  const text = planWith(line('T1', 'One', 'depends on: T2; '), line('T2', 'Two', 'depends on: T1; '), line('T3', 'Three'))

  await start($, on, { ...registeredPlan(), stacks: [] }, {}, { bottom: text, draft: text })

  const ui = await openAt($, 48)
  const drawn = await texts(ui)

  expect(drawn.slice(drawn.findIndex(text => text.startsWith('WAVES')), drawn.findIndex(text => text.startsWith('REVIEW')))).toEqual(expect.arrayContaining(['T3', 'T1 T2']))
  await ui.unmount()
})

/** A plan registered by this session whose draft copy is the registered text. */
function planNamed(slug: string, extra: object = {}) {
  return { ...registeredPlan(), slug, draft: `${ROOT}/.tasks/drafts/${slug}/plan.md`, ...extra }
}

/** The names of the plans a tab drew, in order. */
function namesDrawn(drawn: string[]): string[] {
  return drawn.filter(text => /^(p|theirs)\d?$/.test(text))
}

test('plans over the limit are counted, and the newest are the ones drawn', async ($, on) => {
  const plans = Array.from({ length: 10 }, (_, at) => planNamed(`p${at}`))
  const files = Object.fromEntries(plans.map(plan => [plan.draft, REGISTERED]))

  await start($, on, registeredPlan(), { store: keptItems(plans, REGISTERED), files })

  const ui = await openAt($, 48)
  const drawn = await texts(ui)

  expect(namesDrawn(drawn)).toEqual(['p9', 'p8', 'p7', 'p6', 'p5', 'p4', 'p3', 'p2'])
  expect(drawn).toContain('2 more plans not shown')
  await ui.unmount()
})

test('the newest plan that is not merged comes first, then the rest newest first', async ($, on) => {
  const merged = (plan: ReturnType<typeof planNamed>) => ({ ...plan, stacks: plan.stacks.map(stack => ({ ...stack, branches: stack.branches.map(branch => ({ ...branch, merged: 'abc' })) })) })
  const plans = [planNamed('p0'), planNamed('p1'), merged(planNamed('p2'))]
  const files = Object.fromEntries(plans.map(plan => [plan.draft, REGISTERED]))

  await start($, on, registeredPlan(), { store: keptItems(plans, REGISTERED), files })

  const ui = await openAt($, 48)

  expect(namesDrawn(await texts(ui))).toEqual(['p1', 'p2', 'p0'])
  await ui.unmount()
})

test('the plans of other sessions are drawn after this session\'s, under their own heading', async ($, on) => {
  const plans = [planNamed('p0'), planNamed('p1'), planNamed('theirs', { session: 's2' })]
  const files = Object.fromEntries(plans.map(plan => [plan.draft, REGISTERED]))

  await start($, on, registeredPlan(), { store: keptItems(plans, REGISTERED), files })

  const ui = await openAt($, 48)
  const drawn = await texts(ui)

  expect(namesDrawn(drawn)).toEqual(['p1', 'p0', 'theirs'])
  expect(drawn.indexOf('p0')).toBeLessThan(drawn.indexOf('Other sessions'))
  expect(drawn.indexOf('Other sessions')).toBeLessThan(drawn.indexOf('theirs'))
  await ui.unmount()
})

/** A plan of two branches: the bottom one with 120 tasks, all ticked, and the upper one with 80 that are not. */
async function startFolded($: Parameters<typeof start>[0], on: Parameters<typeof start>[1]) {
  const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, at) => `T${from + at}`)
  const text = planWith(...ids(1, 200).map(id => line(id, 'A task')))
  const base = registeredPlan(UPPER_FOLDER)
  const [first] = base.stacks
  const [bottom, upper] = first?.branches ?? []
  const plan = { ...base, stacks: [{ ...base.stacks[0]!, branches: [{ ...bottom!, tasks: ids(1, 120) }, { ...upper!, tasks: ids(121, 200) }] }] }

  await start($, on, plan, { gates: [gate(FOLDER, BOTTOM, 'pass')] }, { draft: text, bottom: tick(text, ...ids(1, 120)), upper: text })
}

test('rows of a finished branch that is folded are not charged to the rows the tab draws', async ($, on) => {
  await startFolded($, on)

  const ui = await openAt($, 130)
  const drawn = await texts(ui)

  expect(drawn.filter(one => /^T\d+ A task/.test(one))).toHaveLength(80)
  expect(drawn.some(one => one.includes('more tasks not shown'))).toBe(false)
  await ui.unmount()
})

test('rows of a finished branch that is unfolded are charged like any other', async ($, on) => {
  await startFolded($, on)

  const ui = await openAt($, 130)

  await ui.press({ key: FOLD_KEY })

  const drawn = await texts(ui)

  expect(drawn.filter(one => /^T\d+ A task/.test(one))).toHaveLength(150)
  expect(drawn).toContain('50 more tasks not shown, 150 are drawn in all')
  await ui.unmount()
})

test('one wave left out is counted in the singular', async ($, on) => {
  const tasks = Array.from({ length: 25 }, (_, at) => line(`T${at + 1}`, 'Step', at === 0 ? '' : `depends on: T${at}; `))
  const text = planWith(...tasks)

  await start($, on, { ...registeredPlan(), stacks: [] }, {}, { bottom: text, draft: text })

  const ui = await openAt($, 130)

  expect(await texts(ui)).toContain('1 more wave not shown')
  await ui.unmount()
})

test('a plan of 400 tasks in a chain draws a limited number of rows and waves, counts the rest, and stays far under 100,000 characters', async ($, on) => {
  const tasks = Array.from({ length: 400 }, (_, at) => line(`T${at + 1}`, 'A task with a rather long title that is cut to the pane', at === 0 ? '' : `depends on: T${at}; `))
  const text = planWith(...tasks)

  await start($, on, registeredPlan(), {}, { bottom: text, draft: text })

  const ui = await openAt($, 130)
  const drawn = await texts(ui)

  expect(drawn.join('').length).toBeLessThan(40_000)
  expect(drawn.filter(one => /^T\d+ A task/.test(one))).toHaveLength(150)
  expect(drawn.find(one => one.includes('more tasks not shown'))).toMatch(/^\d+ more tasks not shown, 150 are drawn in all$/)
  expect(drawn).toContain('376 more waves not shown')
  await ui.unmount()
})

for (const columns of [24, 48, 130]) {
  test(`in a pane ${columns} columns wide no drawn text is wider than the pane and every row has its mark`, async ($, on) => {
    const long = 'A title that goes on and on beyond any pane of ours'
    const text = planWith(line('T1', long), line('T2', long, 'depends on: T1; '), line('T3', long), line('T4', long), line('T5', long))

    await start($, on, registeredPlan(), { gates: [gate(FOLDER, BOTTOM, 'fixing', { rows: [gateRow('F1', 'a.ts', 'open')] })] }, { bottom: text, draft: text })

    const ui = await openAt($, columns)
    const drawn = await texts(ui)

    expect(drawn.filter(one => cellsOf(one) > columns)).toEqual([])
    expect(drawn.filter(one => one.includes('T2'))).not.toHaveLength(0)
    for (const id of ['T1', 'T2', 'T3', 'T4', 'T5']) expect(await row(ui, id)).toMatch(new RegExp(`^[○●◑◎↻✓] ${id} `))

    await ui.unmount()
  })
}

test('a row keeps its title in at least eight cells and drops the word before cutting it further, and what a task waits on goes under it', () => {
  const wide = rowTexts(rowOf('Long title that fits'), 130)
  const narrow = rowTexts(rowOf('Long title that fits'), 20)
  const waiting = rowTexts(rowOf('Title', 'not-started', ['T1 until the review of a-long-branch-name passed']), 40)

  expect(wide).toMatchObject({ title: 'T1 Long title that fits', word: 'working', below: '' })
  expect(narrow.word).toBe('')
  expect(cellsOf(narrow.lead + narrow.title)).toBeLessThanOrEqual(20)
  expect(waiting.word).toBe('')
  expect(waiting.below.trim()).toMatch(/^after T1 until the review/)
})

test('a fold that cannot be kept is told to the person', async () => {
  const toasts: string[] = []

  actionsOn({ ui: { toast: (text: string) => void toasts.push(text) } } as never).toggle('key')
  await Promise.resolve().then(() => Promise.resolve())

  expect(toasts).toHaveLength(1)
  expect(toasts[0]).toMatch(/^The branch could not be folded: /)
})

test('two stacks of a plan with the same name leave every element key of the tab different', async ($, on) => {
  const plan = registeredPlan()
  const twins = { ...plan, stacks: plan.stacks.map(stack => ({ ...stack, name: 'Stack 1' })) }

  await start($, on, twins)

  const ui = await openAt($, 48)
  const keys = (await ui.findAll({})).flatMap(element => (element.key === undefined ? [] : [element.key]))

  expect(keys.length).toBeGreaterThan(0)
  expect(new Set(keys).size).toBe(keys.length)
  expect(await texts(ui)).toEqual(expect.arrayContaining(['T5 Docs']))
  await ui.unmount()
})
