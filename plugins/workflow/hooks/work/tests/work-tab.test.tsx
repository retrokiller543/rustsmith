import { expect, test } from 'claude-code/testing'

import { ask } from './inbox-kit'
import { BOTTOM, UPPER } from './items-kit'
import { REQUEST } from './fixtures'
import { DOCS, REGISTERED, registeredPlan, tick, UPPER_FOLDER } from './registered-kit'
import { keysOf, labels, openTab, spawnImplementer, texts } from './session-kit'
import { ACT, BUILT_ACT, drawnAt, forgeOf, mergedPlan, OTHER, pull, READ_THREADS, startWork, watching } from './work-tab-kit'

test('the newest item that is not merged is a card with its stages, progress and branches, and the others are lines that unfold and stay unfolded', async ($, on) => {
  await startWork($, on, [ACT, registeredPlan(UPPER_FOLDER)], [pull({ checks: ['FAILURE'] })])

  const ui = await openTab($, 'work', 60)
  const drawn = await texts(ui)

  expect(drawn).toEqual(expect.arrayContaining(['✓Plan', '●Build', '○Ship', '○Green', '○Review', '○Merged', ' 2/5 tasks', `├─ #12 ${BOTTOM}`, 'CI ✗', 'review ✓']))
  expect(drawn.indexOf('#7 ')).toBeGreaterThan(drawn.indexOf('●Build'))
  expect(drawn).not.toContain('└─ fix/typo')
  await ui.press({ key: 'toggle-item-act:fix/typo' })
  expect(await texts(ui)).toContain('└─ fix/typo')
  await ui.unmount()
  expect(await drawnAt($, 60)).toContain('└─ fix/typo')
})

test('a stage that rests on threads nobody read is drawn with a question mark, never as green', async ($, on) => {
  await startWork($, on, [BUILT_ACT], [pull()])

  const ui = await openTab($, 'work', 60)
  const drawn = await texts(ui)

  expect(drawn).toEqual(expect.arrayContaining([' GREEN ? ', '●Green ?', 'CI ✓', 'threads ?', 'green so far, some facts not read']))
  expect((await ui.find({ type: 'Text', text: ' GREEN ? ' }))?.props.color).toBe('warning')
  await ui.unmount()
})

test('a pull request that was closed is drawn closed, and the card says so', async ($, on) => {
  await startWork($, on, [BUILT_ACT], [pull({ state: 'CLOSED' })])

  const ui = await openTab($, 'work', 60)

  expect((await ui.find({ type: 'Text', text: /^closed$/ }))?.props.color).toBe('error')
  expect(await texts(ui)).not.toContain('CI ✓')
  expect(await texts(ui)).toContain('built, its pull request was closed')
  expect(await texts(ui)).not.toContain('built, no pull request yet')
  await ui.unmount()
})

test('several branches built with closed pull requests say how many were closed', async ($, on) => {
  const plan = registeredPlan(UPPER_FOLDER)
  const [first] = plan.stacks
  const built = { ...plan, stacks: first === undefined ? [] : [first] }

  await startWork($, on, [built], [pull({ state: 'CLOSED' }), pull({ number: 13, branch: UPPER, state: 'CLOSED' })], {}, { bottom: tick(REGISTERED, 'T1', 'T2', 'T3') })

  const drawn = await drawnAt($, 60)

  expect(drawn).toContain('built, 2 pull requests closed without merging')
  expect(drawn).not.toContain('built, no pull request yet')
})

test("another session's plan is dim, read-only and under its own heading", async ($, on) => {
  await startWork($, on, [OTHER, registeredPlan(UPPER_FOLDER)])

  const ui = await openTab($, 'work', 60)
  const drawn = await texts(ui)

  expect(drawn.indexOf('2026-12-12-export')).toBeGreaterThanOrEqual(0)
  expect(drawn.indexOf('2026-12-12-export')).toBeLessThan(drawn.indexOf('Other sessions'))
  expect(drawn.indexOf('Other sessions')).toBeLessThan(drawn.indexOf('their-plan'))
  expect((await ui.find({ type: 'Text', text: 'their-plan' }))?.props.dimColor).toBe(true)
  expect(drawn.filter(text => text === ' BUILD ')).toHaveLength(1)
  expect(await labels(ui)).not.toContain('Clean up')
  expect((await keysOf(ui)).some(key => key.startsWith('clean-item-plan:their-plan'))).toBe(false)
  await ui.unmount()
})

test('an item whose plan no copy could be found says so when open, and a folded one counts it', async ($, on) => {
  const ghost = { ...registeredPlan(UPPER_FOLDER), slug: 'ghost' }

  await startWork($, on, [ghost, { ...OTHER, slug: 'far' }], [], {}, { draft: null, bottom: null, upper: null })

  const drawn = await drawnAt($, 60)

  expect(drawn).toEqual(expect.arrayContaining(['No copy of its plan.md was found.', '1 note, open it to read them']))
})

test('a pull request without CI is a fact: it is not drawn as unread, and it counts as green', async ($, on) => {
  await startWork($, on, [BUILT_ACT], [pull({ checks: [] })], { commands: { ...forgeOf([pull({ checks: [] })]), ...READ_THREADS }, files: { [REQUEST]: watching(1) } })

  const ui = await openTab($, 'work', 60)
  const drawn = await texts(ui)

  expect(drawn).toEqual(expect.arrayContaining([' GREEN ', '●Green', 'no CI result', 'green, not handed off yet']))
  expect(drawn).not.toContain('threads ?')
  expect((await ui.find({ type: 'Text', text: ' GREEN ' }))?.props.color).toBe('success')
  await ui.unmount()
})

for (const columns of [24, 48, 130]) {
  test(`in a pane ${columns} columns wide nothing drawn is wider than the pane and every element key differs`, async ($, on) => {
    const twins = { ...registeredPlan(UPPER_FOLDER), stacks: registeredPlan(UPPER_FOLDER).stacks.map(stack => ({ ...stack, name: 'Stack' })) }

    await startWork($, on, [ACT, twins, { ...twins, session: 's2' }, mergedPlan()], [pull({ checks: ['FAILURE'], comments: 3 })])
    await spawnImplementer($, 'Build T9 of the plan with a long title that goes on', 'A long description of what this agent does', null)
    await ask($, 'Which flag?')

    const ui = await openTab($, 'work', columns)
    const keys = await keysOf(ui)
    const wide = (await texts(ui)).filter(text => [...text].length > columns)

    expect(wide).toEqual([])
    expect(keys.length).toBeGreaterThan(10)
    expect(new Set(keys).size).toBe(keys.length)
    await ui.unmount()
  })
}

test('the branches of an item are listed under it and not again among the checkouts', async ($, on) => {
  await startWork($, on, [registeredPlan(UPPER_FOLDER)])

  const drawn = await drawnAt($, 130)

  expect(drawn.filter(text => text === 'feat/export-core')).toEqual([])
  expect(drawn.some(text => text.startsWith('OTHER CHECKOUTS · 1 '))).toBe(true)
  expect(drawn).toContain(`└─ ${DOCS}`)
})

test('the forge of a repository is the last line, and an unreadable one is an error', async ($, on) => {
  await startWork($, on, [ACT], [], { commands: { ...forgeOf([]), 'gh pr list': { exitCode: 1, stderr: 'rate limited' } } })

  const ui = await openTab($, 'work', 60)
  const last = (await ui.findAll({ type: 'Text' })).at(-1)

  expect(last?.text).toMatch(/^GitHub unreachable \(/)
  expect(last?.props.color).toBe('error')
  await ui.unmount()
})
