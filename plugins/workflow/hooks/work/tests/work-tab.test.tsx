import { expect, test } from 'claude-code/testing'

import type { ActItem, PlanItem } from '../items/model'
import { ask } from './inbox-kit'
import { BOTTOM, FOLDER, planItem, SLUG, unset, UPPER } from './items-kit'
import { NO_FORGE, REQUEST, ROOT } from './fixtures'
import { DOCS, registeredPlan, REGISTERED, tick, UPPER_FOLDER } from './registered-kit'
import { labels, spawnImplementer, texts } from './session-kit'
import { drawnAt, forgeOf, openWork, pull, READ_THREADS, startWork, watching } from './work-tab-kit'

const ACT: ActItem = { kind: 'act', session: 's1', goal: 'fix the typo', issues: ['#7'], base: 'main', branch: { name: 'fix/typo', tasks: [], worktree: null, pull: null }, handedOffAt: null }
const BUILT_ACT: ActItem = { ...ACT, goal: 'ship the core', issues: [], branch: { name: BOTTOM, tasks: [], worktree: FOLDER, pull: null } }
const OTHER = unset({ session: 's2', slug: 'their-plan', draft: `${ROOT}/.tasks/drafts/their-plan/plan.md` })
const MERGED = 'abc'

/** The plan with every branch merged, as cleanup records it, and these worktrees left. */
function mergedPlan(worktrees: { bottom: string | null; upper: string | null } = { bottom: FOLDER, upper: null }): PlanItem {
  const plan = registeredPlan(UPPER_FOLDER)

  return {
    ...plan,
    stacks: plan.stacks.map(stack => ({
      ...stack,
      branches: stack.branches.map(branch => ({ ...branch, merged: MERGED, worktree: branch.name === BOTTOM ? worktrees.bottom : branch.name === UPPER ? worktrees.upper : null })),
    })),
  }
}

/** The element keys of everything a tab drew. */
async function keysOf(ui: Awaited<ReturnType<typeof openWork>>): Promise<string[]> {
  return (await ui.findAll({})).flatMap(element => (element.key === undefined ? [] : [element.key]))
}

test('the newest item that is not merged is a card with its stages, progress and branches, and the others are lines that unfold and stay unfolded', async ($, on) => {
  await startWork($, on, [ACT, registeredPlan(UPPER_FOLDER)], [pull({ checks: ['FAILURE'] })])

  const ui = await openWork($, 60)
  const drawn = await texts(ui)

  expect(drawn).toEqual(expect.arrayContaining(['✓Plan', '●Build', '○Ship', '○Green', '○Review', '○Merged', ' 2/5 tasks', `├─ #12 ${BOTTOM}`, 'CI ✗', 'review ✓']))
  expect(drawn.indexOf('#7 ')).toBeGreaterThan(drawn.indexOf('●Build'))
  expect(drawn).not.toContain('└─ fix/typo')
  await ui.press({ key: 'toggle-item-act:fix/typo' })
  expect(await texts(ui)).toContain('└─ fix/typo')
  await ui.unmount()
  expect(await texts(await openWork($, 60))).toContain('└─ fix/typo')
})

test('a stage that rests on threads nobody read is drawn with a question mark, never as green', async ($, on) => {
  await startWork($, on, [BUILT_ACT], [pull()])

  const ui = await openWork($, 60)
  const drawn = await texts(ui)

  expect(drawn).toEqual(expect.arrayContaining([' GREEN ? ', '●Green ?', 'CI ✓', 'threads ?', 'green so far, some facts not read']))
  expect((await ui.find({ type: 'Text', text: ' GREEN ? ' }))?.props.color).toBe('warning')
  await ui.unmount()
})

test('a forge that was not read leaves the pull request of a branch unknown, and a branch with no worktree says so', async ($, on) => {
  const unreadable = { ...NO_FORGE, 'git remote get-url origin': { stdout: 'git@code.example.org:acme/app.git\n' } }

  await startWork($, on, [BUILT_ACT, registeredPlan(UPPER_FOLDER)], [], { commands: unreadable })

  const drawn = await drawnAt($, 60)

  expect(drawn).toEqual(expect.arrayContaining(['PR ?', 'no worktree', 'code.example.org: no gh or tea login for this host']))
  expect(drawn).not.toContain('no PR')
})

test('a repository without an origin has no pull requests, which the tab says and does not question', async ($, on) => {
  await startWork($, on, [BUILT_ACT, registeredPlan(UPPER_FOLDER)], [], { commands: NO_FORGE })

  const drawn = await drawnAt($, 60)

  expect(drawn).toEqual(expect.arrayContaining(['no PR', 'no worktree', 'no origin remote']))
  expect(drawn).not.toContain('PR ?')
})

test('merged neighbours fold to one line that unfolds, and a branch of another stack stands alone', async ($, on) => {
  await startWork($, on, [mergedPlan({ bottom: FOLDER, upper: UPPER_FOLDER })])

  const ui = await openWork($, 60)

  await ui.press({ key: `toggle-item-plan:${SLUG}` })
  expect(await texts(ui)).toEqual(expect.arrayContaining(['└─ ▸ 2 branches', 'merged', `└─ ${DOCS}`]))
  expect(await texts(ui)).not.toContain(`├─ ${BOTTOM}`)
  await ui.press({ key: `fold-item-plan:${SLUG}-stack-Stack 1-run-item-plan:${SLUG}:${BOTTOM}` })
  expect(await texts(ui)).toEqual(expect.arrayContaining([`   ├─ ${BOTTOM}`, `   └─ ${UPPER}`]))
  await ui.unmount()
})

test('a branch whose pull request merged but whose worktree holds changes stays a line of its own', async ($, on) => {
  const head = (branch: string) => ({ 'git symbolic-ref HEAD': { stdout: `refs/heads/${branch}\n` }, 'git status --porcelain': { stdout: ' M a.ts\n M b.ts\n' } })
  const plan = registeredPlan(UPPER_FOLDER)
  const pulled = { ...plan, stacks: plan.stacks.map(stack => ({ ...stack, branches: stack.branches.map(branch => ({ ...branch, pull: branch.name === BOTTOM ? 12 : branch.name === UPPER ? 13 : null })) })) }
  const pulls = [pull({ state: 'MERGED' }), pull({ number: 13, branch: UPPER, state: 'MERGED' })]

  await startWork($, on, [pulled], pulls, { commandsIn: { [FOLDER]: head(BOTTOM), [UPPER_FOLDER]: head(UPPER) } })

  const drawn = await drawnAt($, 60)

  expect(drawn).toEqual(expect.arrayContaining([`├─ #12 ${BOTTOM}`, `└─ #13 ${UPPER}`, 'merged', '2 changed']))
  expect(drawn.some(text => text.includes('2 PRs'))).toBe(false)
})

test('green neighbours with every fact read and nothing open fold', async ($, on) => {
  const pulls = [pull(), pull({ number: 13, branch: UPPER })]
  const commands = { ...forgeOf(pulls), ...READ_THREADS }

  await startWork($, on, [registeredPlan(UPPER_FOLDER)], [], { commands, files: { [REQUEST]: watching(2) } }, { upper: tick(REGISTERED, 'T2') })

  const read = await drawnAt($, 60)

  expect(read).toEqual(expect.arrayContaining(['└─ ▸ #12–#13 · 2 PRs', 'CI ✓']))
  expect(read).not.toContain(`├─ #12 ${BOTTOM}`)
  expect(read).not.toContain('threads ?')
})

test('a run of merged and green branches says only what is known of each', async ($, on) => {
  const plan = registeredPlan(UPPER_FOLDER)
  const mixed = { ...plan, stacks: plan.stacks.map(stack => ({ ...stack, branches: stack.branches.map(branch => (branch.name === BOTTOM ? { ...branch, merged: MERGED } : branch)) })) }
  const commands = { ...forgeOf([pull({ state: 'MERGED' }), pull({ number: 13, branch: UPPER })]), ...READ_THREADS }

  await startWork($, on, [mixed], [], { commands, files: { [REQUEST]: watching(2) } }, { upper: tick(REGISTERED, 'T2') })

  const drawn = await drawnAt($, 60)

  expect(drawn).toEqual(expect.arrayContaining(['└─ ▸ #12–#13 · 2 PRs', '1 merged', '1 CI ✓']))
  expect(drawn).not.toContain('CI ✓')
})

test('green neighbours whose threads nobody read are lines of their own', async ($, on) => {
  await startWork($, on, [registeredPlan(UPPER_FOLDER)], [pull(), pull({ number: 13, branch: UPPER })], {}, { upper: tick(REGISTERED, 'T2') })

  const unread = await drawnAt($, 60)

  expect(unread).toEqual(expect.arrayContaining([`├─ #12 ${BOTTOM}`, `└─ #13 ${UPPER}`, 'threads ?']))
  expect(unread.some(text => text.includes('#12–#13'))).toBe(false)
})

test('a pull request that was closed is drawn closed, and the card says so', async ($, on) => {
  await startWork($, on, [BUILT_ACT], [pull({ state: 'CLOSED' })])

  const ui = await openWork($, 60)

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

test('an item reached after the branches are used up is not drawn as green when its CI failed', async ($, on) => {
  const many = planItem({ slug: 'many', stacks: [{ name: 'Stack 1', base: 'main', branches: Array.from({ length: 60 }, (_, at) => ({ name: `feat/${at}`, tasks: [], worktree: null, pull: null })) }] })

  await startWork($, on, [BUILT_ACT, many], [pull({ checks: ['FAILURE'] })])

  const failed = await drawnAt($, 60)

  expect(failed).toContain('1 of 1 pull request held')
  expect(failed).not.toContain('green, not handed off yet')
})

test('an item reached after the branches are used up says its facts were not read when its threads were not', async ($, on) => {
  const many = planItem({ slug: 'many', stacks: [{ name: 'Stack 1', base: 'main', branches: Array.from({ length: 60 }, (_, at) => ({ name: `feat/${at}`, tasks: [], worktree: null, pull: null })) }] })

  await startWork($, on, [BUILT_ACT, many], [pull()])

  const unread = await drawnAt($, 60)

  expect(unread).toEqual(expect.arrayContaining(['green so far, some facts not read', ' GREEN ? ']))
  expect(unread).not.toContain('green, not handed off yet')
})

test("another session's plan is dim, read-only and under its own heading", async ($, on) => {
  await startWork($, on, [OTHER, registeredPlan(UPPER_FOLDER)])

  const ui = await openWork($, 60)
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

test('a merged item whose worktree remains has Clean up, which only asks the lead, and an item of another session or one not merged has none', async ($, on) => {
  const trace = await startWork($, on, [mergedPlan(), { ...mergedPlan(), session: 's2', slug: 'theirs' }, { ...ACT, goal: 'open work' }])
  const ui = await openWork($, 60)

  expect(await texts(ui)).toContain('1 worktree can be cleaned up')
  expect((await labels(ui)).filter(label => label === 'Clean up')).toHaveLength(1)
  await ui.press({ key: `clean-item-plan:${SLUG}` })
  expect(trace.prompts).toEqual([`Please clean up the work item \`${SLUG}\`: call the work tool with action cleanup.`])
  await ui.unmount()
})

test('Clean up that the lead cannot be sent is told to the person', async ($, on) => {
  const trace = await startWork($, on, [mergedPlan()], [], { isPromptRefused: true })
  const ui = await openWork($, 60)

  await ui.press({ key: `clean-item-plan:${SLUG}` })
  await Promise.resolve().then(() => Promise.resolve())
  expect(trace.toasts.filter(toast => toast.startsWith('The lead could not be told: '))).toHaveLength(1)
  await ui.unmount()
})

test('what waits in Needs you is one line that opens it, whatever the number of items', async ($, on) => {
  const trace = await startWork($, on, [ACT, BUILT_ACT, registeredPlan(UPPER_FOLDER)])

  await ask($, 'Which flag?')
  await ask($, 'Which port?')

  const ui = await openWork($, 60)

  expect((await labels(ui)).filter(label => String(label).startsWith('Open Needs you'))).toEqual(['Open Needs you, 2 wait'])
  expect(await texts(ui)).toEqual(expect.arrayContaining(['◆ 2 ', 'need you ›']))
  trace.opens.length = 0
  await ui.press({ key: 'open-needs-you' })
  await Promise.resolve().then(() => Promise.resolve())
  expect(trace.opens.map(open => open.id)).toEqual(['workflow-inbox'])
  await ui.unmount()
})

test('a count of what waits that cannot be read is drawn as unknown', async ($, on) => {
  on('state.get', { plugin: 'workflow', key: 'questions' } as object, () => ({ deny: 'no state here' }))
  await startWork($, on, [ACT])

  expect(await drawnAt($, 60)).toEqual(expect.arrayContaining(['◆ ? ']))
})

test('without a question the tab draws no line about Needs you', async ($, on) => {
  await startWork($, on, [ACT])

  expect((await drawnAt($, 60)).some(text => text.includes('need you'))).toBe(false)
})

test('an item whose plan no copy could be found says so when open, and a folded one counts it', async ($, on) => {
  const ghost = { ...registeredPlan(UPPER_FOLDER), slug: 'ghost' }

  await startWork($, on, [ghost, { ...OTHER, slug: 'far' }], [], {}, { draft: null, bottom: null, upper: null })

  const drawn = await drawnAt($, 60)

  expect(drawn).toEqual(expect.arrayContaining(['No copy of its plan.md was found.', '1 note, open it to read them']))
})

test('a pull request without CI is a fact: it is not drawn as unread, and it counts as green', async ($, on) => {
  await startWork($, on, [BUILT_ACT], [pull({ checks: [] })], { commands: { ...forgeOf([pull({ checks: [] })]), ...READ_THREADS }, files: { [REQUEST]: watching(1) } })

  const ui = await openWork($, 60)
  const drawn = await texts(ui)

  expect(drawn).toEqual(expect.arrayContaining([' GREEN ', '●Green', 'no CI result', 'green, not handed off yet']))
  expect(drawn).not.toContain('threads ?')
  expect((await ui.find({ type: 'Text', text: ' GREEN ' }))?.props.color).toBe('success')
  await ui.unmount()
})

test('green neighbours without CI fold and say green', async ($, on) => {
  const commands = { ...forgeOf([pull({ checks: [] }), pull({ number: 13, branch: UPPER, checks: [] })]), ...READ_THREADS }

  await startWork($, on, [registeredPlan(UPPER_FOLDER)], [], { commands, files: { [REQUEST]: watching(2) } }, { upper: tick(REGISTERED, 'T2') })

  const none = await drawnAt($, 60)

  expect(none).toEqual(expect.arrayContaining(['└─ ▸ #12–#13 · 2 PRs', 'green']))
  expect(none).not.toContain('CI ✓')
  expect(none).not.toContain(`├─ #12 ${BOTTOM}`)
})

test('a run of green neighbours says CI passed only when it did on every one of them', async ($, on) => {
  const commands = { ...forgeOf([pull(), pull({ number: 13, branch: UPPER, checks: [] })]), ...READ_THREADS }

  await startWork($, on, [registeredPlan(UPPER_FOLDER)], [], { commands, files: { [REQUEST]: watching(2) } }, { upper: tick(REGISTERED, 'T2') })

  const some = await drawnAt($, 60)

  expect(some).toEqual(expect.arrayContaining(['└─ ▸ #12–#13 · 2 PRs', 'green']))
  expect(some).not.toContain('CI ✓')
})

test('a folded item draws no branches, so it takes none off the budget of the item that is unfolded after it', async ($, on) => {
  const branches = (count: number, prefix: string) => Array.from({ length: count }, (_, at) => ({ name: `${prefix}/${at}`, tasks: [], worktree: null, pull: null }))
  const folded = planItem({ slug: 'folded', stacks: [{ name: 'Stack 1', base: 'main', branches: branches(60, 'one') }] })
  const unfolded = planItem({ slug: 'unfolded', stacks: [{ name: 'Stack 1', base: 'main', branches: branches(5, 'two') }] })

  await startWork($, on, [unfolded, folded, ACT])

  const ui = await openWork($, 60)

  await ui.press({ key: 'toggle-item-plan:unfolded' })

  const drawn = await texts(ui)

  expect(drawn.filter(text => /^[├└]─ two\/\d$/.test(text))).toHaveLength(5)
  expect(drawn.some(text => text.includes('more branches not shown'))).toBe(false)
  await ui.unmount()
})

test('more items than the tab draws are counted, and the branches of one are bounded too', async ($, on) => {
  const acts = Array.from({ length: 30 }, (_, at): ActItem => ({ ...ACT, goal: `work ${at}`, branch: { ...ACT.branch, name: `fix/${at}` } }))
  const many = planItem({ slug: 'many', stacks: [{ name: 'Stack 1', base: 'main', branches: Array.from({ length: 70 }, (_, at) => ({ name: `feat/${at}`, tasks: [], worktree: null, pull: null })) }] })

  await startWork($, on, [...acts, many])

  const drawn = await drawnAt($, 60)

  expect(drawn.filter(text => /^work \d+$/.test(text))).toHaveLength(11)
  expect(drawn).toContain('19 more items not shown')
  expect(drawn).toContain('10 more branches not shown')
})

for (const columns of [24, 48, 130]) {
  test(`in a pane ${columns} columns wide nothing drawn is wider than the pane and every element key differs`, async ($, on) => {
    const twins = { ...registeredPlan(UPPER_FOLDER), stacks: registeredPlan(UPPER_FOLDER).stacks.map(stack => ({ ...stack, name: 'Stack' })) }

    await startWork($, on, [ACT, twins, { ...twins, session: 's2' }, mergedPlan()], [pull({ checks: ['FAILURE'], comments: 3 })])
    await spawnImplementer($, 'Build T9 of the plan with a long title that goes on', 'A long description of what this agent does', null)
    await ask($, 'Which flag?')

    const ui = await openWork($, columns)
    const keys = await keysOf(ui)
    const wide = (await texts(ui)).filter(text => [...text].length > columns)

    expect(wide).toEqual([])
    expect(keys.length).toBeGreaterThan(10)
    expect(new Set(keys).size).toBe(keys.length)
    await ui.unmount()
  })
}

test('two plans whose slug and branch names join the same way get keys of their own', async ($, on) => {
  const named = (slug: string, branch: string) => ({ ...planItem({ slug, draft: `${ROOT}/.tasks/drafts/${slug}/plan.md` }), stacks: [{ name: 'Stack 1', base: 'main', branches: [{ name: branch, tasks: [], worktree: null, pull: null }] }] })

  await startWork($, on, [named('export', 'v2-core'), named('export-v2', 'core')])

  const ui = await openWork($, 60)

  await ui.press({ key: 'toggle-item-plan:export' })

  const keys = await keysOf(ui)

  expect(await texts(ui)).toEqual(expect.arrayContaining(['└─ v2-core', '└─ core']))
  expect(new Set(keys).size).toBe(keys.length)
  await ui.unmount()
})

test('the stacks of a plan are headed in order, each before its own branches', async ($, on) => {
  await startWork($, on, [registeredPlan(UPPER_FOLDER)])

  const drawn = await drawnAt($, 60)
  const at = (text: string) => drawn.findIndex(drawnText => drawnText.includes(text))
  const places = ['Stack 1 · on main', BOTTOM, UPPER, 'Stack 2 · on main', DOCS].map(at)

  expect(places.every(place => place >= 0)).toBe(true)
  expect(places).toEqual([...places].sort((a, b) => a - b))
})

test('the branches of an item are listed under it and not again among the checkouts', async ($, on) => {
  await startWork($, on, [registeredPlan(UPPER_FOLDER)])

  const drawn = await drawnAt($, 130)

  expect(drawn.filter(text => text === 'feat/export-core')).toEqual([])
  expect(drawn.some(text => text.startsWith('OTHER CHECKOUTS · 1 '))).toBe(true)
  expect(drawn).toContain(`└─ ${DOCS}`)
})

test('the forge of a repository is the last line, and an unreadable one is an error', async ($, on) => {
  await startWork($, on, [ACT], [], { commands: { ...forgeOf([]), 'gh pr list': { exitCode: 1, stderr: 'rate limited' } } })

  const ui = await openWork($, 60)
  const last = (await ui.findAll({ type: 'Text' })).at(-1)

  expect(last?.text).toMatch(/^GitHub unreachable \(/)
  expect(last?.props.color).toBe('error')
  await ui.unmount()
})

test('the pull requests of the watch past the limit are counted', async ($, on) => {
  const pulls = Array.from({ length: 10 }, (_, at) => ({ number: 20 + at, branch: BOTTOM, worktree: FOLDER }))

  await startWork($, on, [ACT], [], { commands: { ...forgeOf([]), ...READ_THREADS }, files: { [REQUEST]: JSON.stringify({ pulls, handledThrough: 0, pending: [] }) } })

  const drawn = await drawnAt($, 60)

  expect(drawn.some(text => text.startsWith('WATCH · 10 pull requests'))).toBe(true)
  expect(drawn).toContain('2 more not shown')
})

test('checkouts past the limit are counted', async ($, on) => {
  const listed = Array.from({ length: 15 }, (_, at) => [`worktree ${ROOT}-${at}`, 'HEAD abc', `branch refs/heads/b${at}`, ''].join('\n')).join('\n')

  await startWork($, on, [ACT], [], { commands: { ...forgeOf([]), 'git worktree list --porcelain': { stdout: listed } } })

  const drawn = await drawnAt($, 60)

  expect(drawn.some(text => text.startsWith('OTHER CHECKOUTS · 15 '))).toBe(true)
  expect(drawn).toContain('3 more not shown')
})
