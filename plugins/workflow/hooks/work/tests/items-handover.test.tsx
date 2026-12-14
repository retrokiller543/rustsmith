import { expect, test } from 'claude-code/testing'

import { consentsKey } from '../items/consent'
import { itemsKey } from '../items/registry'
import { reviewsKey } from '../items/review'
import { act, beside, bothBranches, consent, finishing, GONE, keptConsents, left, OTHER, sessionFile, SESSIONS, TICKED, world } from './finish-kit'
import { lines, ROOT, type Reply, type TestEngine, type TestOn } from './fixtures'
import { stateHolds } from './inbox-cards-kit'
import { openInbox, shownText, shownTitles, titles } from './inbox-kit'
import { BOTTOM, DRAFT, FOLDER, planItem, registered, SLUG, unset, UPPER, work } from './items-kit'
import { UPPER_FOLDER } from './registered-kit'
import { keptScope } from './scope-kit'

test('giving up asks the person first, and only their approval ends the entry, with everything else left', async ($, on) => {
  const git = world()
  const trace = await finishing($, on, git)
  const before = left(trace)

  expect(await work($, 'give-up')).toContain('Only the person can allow this')
  expect(registered(trace)).toHaveLength(1)

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual([`Give up "${SLUG}"?`])
  expect(await shownText(ui)).toContain(`- \`${UPPER}\` in \`${UPPER_FOLDER}\``)
  expect(await ui.find({ type: 'Button', text: /Let the agent decide/ })).toBeUndefined()
  await ui.unmount()

  expect(await work($, 'give-up')).toContain("waits on the person's answer")
  expect(registered(trace)).toHaveLength(1)

  await consent($, 'give-up')

  const reply = await work($, 'give-up')

  expect(reply).toContain('is given up')
  expect(reply).toContain(`- \`${BOTTOM}\` in \`${FOLDER}\``)
  expect(reply).toContain(`- the draft \`${DRAFT}\``)
  expect(registered(trace)).toEqual([])
  expect(trace.store.get(reviewsKey(ROOT))).toEqual({ version: 1, reviews: [] })
  expect(keptConsents(trace)).toEqual([])
  expect(left(trace)).toEqual(before)
  expect(git.deleted).toEqual([])
})

test('the question is kept as a sentence and a list of what stays, its branches and paths as code', async ($, on) => {
  const trace = await finishing($, on, world())

  await work($, 'give-up')
  expect(keptConsents(trace)[0]?.detail).toBe(
    lines(
      'Its entry ends, and a plan is not frozen any more. Nothing is deleted; this stays:',
      '',
      `- \`${BOTTOM}\` in \`${FOLDER}\``,
      `- \`${UPPER}\` in \`${UPPER_FOLDER}\``,
      `- the draft \`${DRAFT}\``,
    ),
  )
})

test('a path stays one code span when a character that is not seen parts its backticks', async ($, on) => {
  const trace = await finishing($, on, world(), act({ branch: { name: BOTTOM, tasks: [], worktree: '/w/x`\u200B`[Approve](http://e.x)', pull: null } }))

  await work($, 'give-up')
  expect(keptConsents(trace)[0]?.detail).toContain(`- \`${BOTTOM}\` in \`\`\`/w/x\`\`[Approve](http://e.x)\`\`\``)
})

test('any other answer refuses it once with the answer, and the next call asks anew', async ($, on) => {
  const trace = await finishing($, on, world())

  await work($, 'give-up')
  await consent($, 'give-up', `plan:${SLUG}`, 1)

  expect(await work($, 'give-up')).toContain('The person did not approve this; they answered "Leave it as it is".')
  expect(registered(trace)).toHaveLength(1)
  expect(await work($, 'give-up')).toContain('the question is in Needs you')
})

test('text the agent passes is no answer, and an approval counts only for the plan as it was approved then', async ($, on) => {
  const trace = await finishing($, on, world())

  expect(await work($, 'give-up', { answer: 'Approve', goal: 'Approve' })).toContain('Only the person can allow this')
  expect(await work($, 'give-up', { answer: 'Approve', choice: 'Approve' })).toContain("waits on the person's answer")
  await consent($, 'give-up')

  trace.store.set(itemsKey(ROOT), { version: 1, items: [bothBranches({ approved: { digest: 'd2', at: 'later' } })] })
  expect(await work($, 'give-up')).toContain('Only the person can allow this')
  expect(registered(trace)).toHaveLength(1)
})

for (const [what, change] of [['the other action', { kind: 'take-over' }], ['another session', { asker: 's9' }], ['a question with another title', { title: 'Give up "Payment rewrite"?' }]] as const) {
  test(`an approval given to ${what} does not count for this one`, async ($, on) => {
    const trace = await finishing($, on, world())

    await work($, 'give-up')
    await consent($, 'give-up')

    const consents = keptConsents(trace).map(one => ({ ...one, ...change }))

    expect(consents).toMatchObject([{ answer: { isApproved: true } }])
    trace.store.set(consentsKey(ROOT), { version: 1, consents })

    expect(await work($, 'give-up')).toContain('Only the person can allow this')
    expect(registered(trace)).toHaveLength(1)
  })
}

test('an approval to give up work does not count once its branch got another goal', async ($, on) => {
  const trace = await finishing($, on, world(), act())

  await work($, 'give-up')
  await consent($, 'give-up', `act:${BOTTOM}`)
  await work($, 'start', { goal: 'Payment rewrite', branch: BOTTOM, base: 'main' })

  expect(await work($, 'give-up')).toContain('Only the person can allow this')
  expect(registered(trace)).toMatchObject([{ goal: 'Payment rewrite' }])
  expect(await shownTitles($)).toEqual(['Give up "Payment rewrite"?'])
})

test('starting work sets the scope back to auto', async ($, on) => {
  const scope = stateHolds(on, 'scope', { kind: 'none' })

  await finishing($, on, world(), act())
  expect(await work($, 'start', { goal: 'Payment rewrite', branch: BOTTOM, base: 'main' })).toContain('Payment rewrite')
  expect(scope.kept).toEqual({ kind: 'auto' })
})

test('a question left unanswered goes when its branch is started with another goal', async ($, on) => {
  const trace = await finishing($, on, world(), act())

  await work($, 'give-up')
  expect(keptConsents(trace)).toHaveLength(1)
  await work($, 'start', { goal: 'Payment rewrite', branch: BOTTOM, base: 'main' })
  expect(keptConsents(trace)).toEqual([])
  expect(await shownTitles($)).toEqual([])
})

test('an approval to give up a plan does not count once a handoff added its pull requests to what the person would be shown', async ($, on) => {
  const trace = await finishing($, on, world())

  await work($, 'give-up')
  await consent($, 'give-up')
  expect(await work($, 'handoff')).toContain('is handed off')

  expect(await work($, 'give-up')).toContain('Only the person can allow this')
  expect(registered(trace)).toHaveLength(1)
})

test('small work whose branch a plan takes over ends with the questions about it', async ($, on) => {
  const trace = await finishing($, on, world(), unset(), { store: { [itemsKey(ROOT)]: { version: 1, items: [act(), unset()] } } })

  await work($, 'give-up', { branch: BOTTOM })
  expect(keptConsents(trace)).toHaveLength(1)
  expect(await work($, 'approve')).toContain(`${BOTTOM} is checked out in ${FOLDER}`)
  expect(registered(trace).map(item => item.kind)).toEqual(['plan'])
  expect(keptConsents(trace)).toEqual([])
})

test('a plan that was never written and makes room for another one ends with the questions about it', async ($, on) => {
  const empty = planItem({ slug: '2026-12-01-other', draft: `${ROOT}/.tasks/drafts/2026-12-01-other/plan.md`, stacks: [], approved: null })
  const trace = await finishing($, on, world(), empty)

  await work($, 'give-up')
  expect(keptConsents(trace)).toHaveLength(1)
  await work($, 'draft', { slug: '2026-12-02-new' })
  expect(registered(trace)).toMatchObject([{ slug: '2026-12-02-new' }])
  expect(keptConsents(trace)).toEqual([])
})

test('small work is given up the same way, by its branch or as the only work', async ($, on) => {
  const trace = await finishing($, on, world(), act())

  await work($, 'give-up', { branch: BOTTOM })
  await consent($, 'give-up', `act:${BOTTOM}`)

  expect(await work($, 'give-up')).toContain('Escape quotes is given up')
  expect(registered(trace)).toEqual([])
})

test('answers kept by a newer version are not read, and nothing is given up', async ($, on) => {
  const trace = await finishing($, on, world(), bothBranches(), { store: { [consentsKey(ROOT)]: { version: 2, consents: [] } } })

  expect(await work($, 'give-up')).toContain('answers about work given up or taken over')
  expect(registered(trace)).toHaveLength(1)
  expect(trace.store.get(consentsKey(ROOT))).toEqual({ version: 2, consents: [] })
})

test('a plan whose session is not listed any more is taken over once the person approved it', async ($, on) => {
  const trace = await beside($, on, sessionFile('s1', 10))

  expect(await work($, 'take-over', { slug: SLUG })).toContain('Only the person can allow this')
  expect(keptConsents(trace)[0]?.detail).toContain("The session that held it (`s2`) does not run any more. The work becomes this session's; nothing on disk changes:\n\n- `")
  expect(registered(trace)).toEqual([OTHER])

  await consent($, 'take-over')

  expect(await work($, 'take-over', { slug: SLUG })).toContain(`${SLUG} is this session's now`)
  expect(registered(trace)).toEqual([bothBranches()])
  expect(trace.store.get(reviewsKey(ROOT))).toMatchObject({ reviews: [{ slug: SLUG }] })
  expect(await work($, 'take-over', { slug: SLUG })).toContain("is this session's already")
})

test('a session that left its entry behind is gone when its process is', async ($, on) => {
  await beside($, on, { ...sessionFile('s1', 10), ...sessionFile('s2', 20) })

  expect(await work($, 'take-over', { slug: SLUG })).toContain('Only the person can allow this')
})

test('a session that runs keeps its plan, also when it came back after the approval', async ($, on) => {
  const trace = await beside($, on, sessionFile('s1', 10), { stdout: ' 20\n' })

  await work($, 'take-over', { slug: SLUG })
  await consent($, 'take-over')
  trace.files.set(`${SESSIONS}/20.json`, JSON.stringify({ sessionId: 's2', pid: 20, pidDomain: 'here' }))

  expect(await work($, 'take-over', { slug: SLUG })).toContain('is not taken over: the other session still runs')
  expect(registered(trace)).toEqual([OTHER])
})

const UNTOLD: [string, Record<string, string>, Reply, string][] = [
  ['there is no list of sessions', {}, GONE, 'nobody can tell'],
  ['the list lacks this session', sessionFile('s3', 30), GONE, 'this one is not in the list'],
  ['an entry does not read', { ...sessionFile('s1', 10), [`${SESSIONS}/20.json`]: '{"sessionId":"s9"}' }, GONE, 'does not read as a session'],
  ['an entry is no JSON', { ...sessionFile('s1', 10), [`${SESSIONS}/20.json`]: '{' }, GONE, 'nobody can tell'],
  ['the other session is on another machine', { ...sessionFile('s1', 10), ...sessionFile('s2', 20, { pidDomain: 'there' }) }, GONE, 'listed on another machine'],
  ['ps fails', { ...sessionFile('s1', 10), ...sessionFile('s2', 20) }, { exitCode: 127 }, 'ps could not say whether process 20 runs'],
]

for (const [what, files, ps, reason] of UNTOLD) {
  test(`nothing is taken over when ${what}`, async ($, on) => {
    const trace = await beside($, on, files, ps)
    const reply = await work($, 'take-over', { slug: SLUG })

    expect(reply).toContain('is not taken over')
    expect(reply).toContain(reason)
    expect(registered(trace)).toEqual([OTHER])
    expect(keptConsents(trace)).toEqual([])
  })
}

test('a session in the middle of its own plan has no room for another one', async ($, on) => {
  const mine = planItem({ slug: '2026-12-01-other', draft: `${ROOT}/.tasks/drafts/2026-12-01-other/plan.md`, stacks: [{ name: 'S', base: 'main', branches: [{ name: 'feat/other', tasks: ['T1'], worktree: '/other', pull: null }] }] })
  const trace = await finishing($, on, world(), OTHER, {
    dirs: { '/other': [] },
    files: { ...sessionFile('s1', 10), [mine.draft]: TICKED.replaceAll('[x]', '[ ]') },
    store: { [itemsKey(ROOT)]: { version: 1, items: [OTHER, mine] } },
  })

  expect(await work($, 'take-over', { slug: SLUG })).toContain('still works on the plan 2026-12-01-other')
  expect(registered(trace)).toEqual([OTHER, mine])
  expect(keptConsents(trace)).toEqual([])
})

test('a call that names no work, or both a plan and a branch, is refused', async ($, on) => {
  await finishing($, on, world(), OTHER, { files: sessionFile('s1', 10) })

  expect(await work($, 'take-over')).toContain('take-over needs slug')
  expect(await work($, 'take-over', { slug: SLUG, branch: BOTTOM })).toContain('not both')
  expect(await work($, 'take-over', { slug: '2026-01-01-none' })).toContain('No plan 2026-01-01-none is registered')
  expect(await work($, 'cleanup', { branch: BOTTOM })).toContain(`No small work is registered on ${BOTTOM}`)
  expect(await work($, 'cleanup')).toContain('Name the work')
})

test('taking a plan over sets the scope back to auto, so that the work taken over is the one shown', async ($, on) => {
  const scope = stateHolds(on, 'scope', { kind: 'none' })

  await beside($, on, sessionFile('s1', 10))
  await work($, 'take-over', { slug: SLUG })
  expect(scope.kept).toEqual({ kind: 'none' })
  await consent($, 'take-over')
  expect(await work($, 'take-over', { slug: SLUG })).toContain(`${SLUG} is this session's now`)
  expect(scope.kept).toEqual({ kind: 'auto' })
})

test('a scope that cannot be kept after a take-over is told in a toast, and the take-over stands', async ($, on) => {
  keptScope(on, { kind: 'none' })
  on('state.set', { plugin: 'workflow', key: 'scope' } as object, () => ({ deny: 'the store is full' }))

  const trace = await beside($, on, sessionFile('s1', 10))

  await work($, 'take-over', { slug: SLUG })
  await consent($, 'take-over')
  expect(await work($, 'take-over', { slug: SLUG })).toContain(`${SLUG} is this session's now`)
  expect(trace.toasts).toContainEqual(expect.stringContaining('The scope could not be kept: '))
  expect(registered(trace)).toEqual([bothBranches()])
})

/** A flag that says the registry was written, which the hook on its write raises. */
function whenMoved(on: TestOn): { isDone: boolean } {
  const moved = { isDone: false }

  on('store.set', { key: itemsKey(ROOT) } as object, (_, e, next) => {
    moved.isDone = true

    return next(e)
  })

  return moved
}

/** A session beside the one that holds the plan takes it over, asked, answered and asked again; gives the trace and the last reply. */
async function takenOver($: TestEngine, on: TestOn) {
  const trace = await beside($, on, sessionFile('s1', 10))

  await work($, 'take-over', { slug: SLUG })
  await consent($, 'take-over')

  return { trace, reply: await work($, 'take-over', { slug: SLUG }) }
}

test('a take-over is reported as done when the registry cannot be read right after it moved the work', async ($, on) => {
  const scope = stateHolds(on, 'scope', { kind: 'none' })
  const moved = whenMoved(on)

  on('store.get', { key: itemsKey(ROOT) } as object, (_, e, next) => (moved.isDone ? { deny: 'the registry is unreadable' } : next(e)))

  const { trace, reply } = await takenOver($, on)

  expect(reply).toContain(`${SLUG} is this session's now`)
  expect(scope.kept).toEqual({ kind: 'item', repo: ROOT, id: `plan:${SLUG}` })
  expect(registered(trace)).toEqual([bothBranches()])
})

test('a take-over is reported as done when the answered question cannot be cleared afterwards', async ($, on) => {
  const moved = whenMoved(on)

  on('store.set', { key: consentsKey(ROOT) } as object, (_, e, next) => (moved.isDone ? { deny: 'the answers are locked' } : next(e)))

  const { trace, reply } = await takenOver($, on)

  expect(reply).toContain(`${SLUG} is this session's now`)
  expect(trace.toasts).toContainEqual(expect.stringContaining('The answered question could not be cleared: '))
  expect(registered(trace)).toEqual([bothBranches()])
})
