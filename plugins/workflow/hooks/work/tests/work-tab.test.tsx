import { expect, test } from 'claude-code/testing'

import { settled } from './focus-kit'
import { ask } from './inbox-kit'
import { BOTTOM, UPPER } from './items-kit'
import { REQUEST } from './fixtures'
import { DOCS, REGISTERED, registeredPlan, tick, UPPER_FOLDER } from './registered-kit'
import { unreadableScope } from './scope-kit'
import { keysOf, labels, openTab, spawnImplementer, texts } from './session-kit'
import { ACT, attachedTo, BUILT_ACT, drawnAt, forgeOf, mergedPlan, OTHER, pull, READ_THREADS, startWork, watching } from './work-tab-kit'

test('the newest item that is not merged is the one card, with its stages, progress and branches, and the other is under a folded line that unfolds and stays unfolded', async ($, on) => {
  await startWork($, on, [ACT, registeredPlan(UPPER_FOLDER)], [pull({ checks: ['FAILURE'] })])

  const ui = await openTab($, 'work', 60)
  const drawn = await texts(ui)

  expect(drawn).toEqual(expect.arrayContaining(['✓Plan', '●Build', '○Ship', '○Green', '○Review', '○Merged', ' 2/5 tasks', `├─ #12 ${BOTTOM}`, 'CI ✗', 'review ✓', '▸ Other work · 1']))
  expect(drawn).not.toContain('#7 ')
  expect(drawn).not.toContain('fix/typo · Build')
  await ui.press({ key: 'toggle-other' })
  expect(await texts(ui)).toEqual(expect.arrayContaining(['▾ Other work · 1', 'fix/typo · Build']))
  await ui.unmount()
  expect(await drawnAt($, 60)).toContain('fix/typo · Build')
})

test('one item and no other is a card, and the line of other work holds only what no work holds, without a count', async ($, on) => {
  await startWork($, on, [BUILT_ACT])

  const drawn = await drawnAt($, 60)

  expect(drawn).toContain('●Ship')
  expect(drawn).toContain('▸ Other work')
  expect(drawn.some(text => text.startsWith('▸ Other work ·'))).toBe(false)
})

test('three registered items show one of them and a single folded line for the rest', async ($, on) => {
  await startWork($, on, [ACT, OTHER, registeredPlan(UPPER_FOLDER)])

  const ui = await openTab($, 'work', 60)
  const drawn = await texts(ui)

  expect(drawn.filter(text => text.startsWith('▸ Other work'))).toEqual(['▸ Other work · 2'])
  expect(drawn.filter(text => text === ' BUILD ?' || text.startsWith('●Build'))).toHaveLength(1)
  expect(drawn.some(text => text.includes('their-plan'))).toBe(false)
  expect(await labels(ui)).not.toContain('Attach')
  await ui.unmount()
})

test("the other work is a line of its own for each item with Attach, this session's before another's, and Attach moves the card there", async ($, on) => {
  await startWork($, on, [OTHER, ACT, registeredPlan(UPPER_FOLDER)])

  const ui = await openTab($, 'work', 60)

  await ui.press({ key: 'toggle-other' })

  const drawn = await texts(ui)

  expect(drawn.indexOf('fix/typo · Build')).toBeGreaterThan(0)
  expect(drawn.indexOf('fix/typo · Build')).toBeLessThan(drawn.indexOf('their-plan · Build'))
  expect((await labels(ui)).filter(label => label === 'Attach')).toHaveLength(2)
  expect((await ui.find({ type: 'Text', text: 'their-plan · Build' }))?.props.dimColor).toBe(true)
  await ui.press({ key: 'attach-other-plan:their-plan' })
  await settled()

  const moved = await texts(ui)

  expect(moved).toEqual(expect.arrayContaining(['their-plan']))
  expect(moved.indexOf('their-plan')).toBeLessThan(moved.indexOf('▾ Other work · 2'))
  await ui.unmount()
})

test("another session's plan that is attached is a dim card with no Clean up and no answer to give", async ($, on) => {
  attachedTo(on, 'plan:their-plan')
  await startWork($, on, [OTHER, registeredPlan(UPPER_FOLDER)])

  const ui = await openTab($, 'work', 60)

  expect((await ui.find({ type: 'Text', text: /^their-plan$/ }))?.props.dimColor).toBe(true)
  expect(await texts(ui)).toContain('▸ Other work · 1')
  expect((await keysOf(ui)).some(key => key.startsWith('clean-item-plan:their-plan'))).toBe(false)
  await ui.unmount()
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

test('work that ended while it was attached reads as the newest unmerged work of the session', async ($, on) => {
  attachedTo(on, 'plan:gone')
  await startWork($, on, [ACT, registeredPlan(UPPER_FOLDER)])

  const drawn = await drawnAt($, 60)

  expect(drawn).toContain('●Build')
  expect(drawn).toContain('▸ Other work · 1')
})

test('a scope that cannot be read is told in place of the tab, and no work is shown as if none were attached', async ($, on) => {
  unreadableScope(on, 'no state here')
  await startWork($, on, [ACT])

  const drawn = await drawnAt($, 60)

  expect(drawn.some(text => text.startsWith('Work could not be drawn: ') && text.includes('no state here'))).toBe(true)
  expect(drawn).not.toContain('●Build')
})

test('an attached item whose plan no copy could be found says so', async ($, on) => {
  const ghost = { ...registeredPlan(UPPER_FOLDER), slug: 'ghost' }

  await startWork($, on, [ghost, { ...OTHER, slug: 'far' }], [], {}, { draft: null, bottom: null, upper: null })

  const drawn = await drawnAt($, 60)

  expect(drawn).toContain('No copy of its plan.md was found.')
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

  const ui = await openTab($, 'work', 130)

  await ui.press({ key: 'toggle-other' })

  const drawn = await texts(ui)

  await ui.unmount()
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
