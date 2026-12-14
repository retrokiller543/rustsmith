import type { EngineInterface } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import type { ActItem, PlanItem } from '../items/model'
import { readItems } from '../items/progress'
import { itemsKey } from '../items/registry'
import { BOTTOM, COPY, DRAFT, FOLDER, SLUG } from './items-kit'
import { openInbox, titles } from './inbox-kit'
import { MERGED_SPEC, REGISTERED, registeredPlan, start, tick, UPPER_COPY, UPPER_FOLDER } from './registered-kit'
import { ROOT } from './fixtures'
import { STRICT_ORIGIN_HEAD } from './git-kit'
import { runWork } from './session-kit'

const ACT: ActItem = { kind: 'act', session: 's2', goal: 'fix it', issues: [], base: 'main', branch: { name: 'fix/x', tasks: [], worktree: null, pull: null }, handedOffAt: null }
const QUESTION = 'Which format?'

const NOTHING_MERGED: GitReply = { exitCode: 1, stdout: '', stderr: '' }
const TRUNK_SPEC = MERGED_SPEC.replace('origin/main', 'origin/trunk')

/** What a git command answered. */
type GitReply = { exitCode: number; stdout: string; stderr: string }

/** An engine that holds these files and this stored value, and answers for session s1: all `readItems` asks of it. A path resolves to itself unless `links` leads it elsewhere, and git answers as `git` says (nothing is merged by default); `asked` collects its commands. */
function engine(files: Record<string, string>, held: unknown, links: Record<string, string> = {}, git: (line: string) => GitReply = () => NOTHING_MERGED, asked: string[] = []): EngineInterface {
  return {
    store: { get: async () => held },
    session: { id: async () => 's1' },
    process: {
      run: async (argv: string[]) => {
        asked.push(argv.join(' '))

        return { ...git(argv.join(' ')), isStdoutTruncated: false }
      },
    },
    fs: {
      exists: async (path: string) => path in files || path in links,
      read: async (path: string) => files[links[path] ?? path],
      stat: async (path: string) => ({ realPath: links[path] ?? path }),
    },
  } as unknown as EngineInterface
}

test('a plan is read from all its copies and its draft: a unit is ticked when any of them has it ticked', async () => {
  const files = { [COPY]: tick(REGISTERED, 'T1'), [UPPER_COPY]: tick(REGISTERED, 'T2'), [DRAFT]: tick(REGISTERED, 'T4') }
  const [entry] = await readItems(engine(files, { version: 1, items: [registeredPlan(UPPER_FOLDER)] }), ROOT)

  expect(entry?.progress).toMatchObject({ slug: SLUG, done: 3, total: 6, questions: [] })
  expect(entry?.progress?.tasks.filter(task => task.done).map(task => task.id)).toEqual(['T1', 'T2', 'T4'])
  expect(entry?.progress?.files.get('T2')).toEqual(['c.ts'])
})

test('an item of this session is mine, one of another session or an act is not, and an act has no progress', async () => {
  const other: PlanItem = { ...registeredPlan(), session: 's2', slug: 'other', draft: `${ROOT}/.tasks/drafts/other/plan.md` }
  const entries = await readItems(engine({ [DRAFT]: REGISTERED }, { version: 1, items: [registeredPlan(), other, ACT] }), ROOT)

  expect(entries.map(({ isMine, progress }) => [isMine, progress === null])).toEqual([
    [true, false],
    [false, true],
    [false, true],
  ])
})

test('a registry stored by a newer version is reported once, however often the board is read', async ($, on) => {
  const trace = await start($, on, registeredPlan())

  trace.store.set(itemsKey(ROOT), { version: 2, items: [] })
  await runWork($, '')
  await runWork($, '')

  expect(trace.toasts.filter(toast => toast.startsWith('Work items could not be loaded:'))).toHaveLength(1)
})

test('an open question of a registered plan shows once, however many copies of the plan name it', async ($, on) => {
  const asked = `${REGISTERED}\n## Open questions\n\n- **${QUESTION}** (user)\n`

  await start($, on, registeredPlan(), { dirs: { [`${FOLDER}/docs/plans`]: [SLUG] } }, { bottom: asked, upper: asked, draft: asked })

  const ui = await openInbox($)

  expect((await titles(ui)).filter(title => title === QUESTION)).toHaveLength(1)
  await ui.unmount()
})

/** Git as the stack's base holds the plan with T1 and T3 ticked. */
function gitWithMerged(line: string): GitReply {
  if (line === MERGED_SPEC) return { exitCode: 0, stdout: 'blob1\n', stderr: '' }

  return line === 'git cat-file blob blob1' ? { exitCode: 0, stdout: tick(REGISTERED, 'T1', 'T3'), stderr: '' } : NOTHING_MERGED
}

test('what is merged is read from the plan on the remote-tracking branch of each stack base, once for each base, and the default branch is not known to hold any', async () => {
  const asked: string[] = []
  const [entry] = await readItems(engine({ [DRAFT]: REGISTERED }, { version: 1, items: [registeredPlan()] }, {}, gitWithMerged, asked), ROOT)

  expect([...(entry?.progress?.merged ?? [])]).toEqual(['T1', 'T3'])
  expect(entry?.progress?.tasks.filter(task => task.done).map(task => task.id)).toEqual(['T1', 'T3'])
  expect(asked).toEqual([STRICT_ORIGIN_HEAD, MERGED_SPEC, 'git cat-file blob blob1'])
})

/** Git as origin's default branch is `trunk` and holds the plan with T1 and T3 ticked, and any other ref is gone. */
function gitWithTrunk(line: string): GitReply {
  if (line === STRICT_ORIGIN_HEAD) return { exitCode: 0, stdout: 'refs/remotes/origin/trunk\n', stderr: '' }

  if (line === TRUNK_SPEC) return { exitCode: 0, stdout: 'blob1\n', stderr: '' }

  return line === MERGED_SPEC ? NOTHING_MERGED : gitWithMerged(line)
}

test('the plan on the default branch counts as merged when the remote-tracking ref of the stack base is gone', async () => {
  const [entry] = await readItems(engine({ [DRAFT]: REGISTERED }, { version: 1, items: [registeredPlan()] }, {}, gitWithTrunk), ROOT)

  expect([...(entry?.progress?.merged ?? [])]).toEqual(['T1', 'T3'])
})

test('a base that is the default branch is read once', async () => {
  const asked: string[] = []
  const git = (line: string): GitReply => (line === STRICT_ORIGIN_HEAD ? { exitCode: 0, stdout: 'refs/remotes/origin/main\n', stderr: '' } : gitWithMerged(line))

  await readItems(engine({ [DRAFT]: REGISTERED }, { version: 1, items: [registeredPlan()] }, {}, git, asked), ROOT)

  expect(asked.filter(line => line === MERGED_SPEC)).toHaveLength(1)
})

test('a missing ref or path means nothing is merged, and a plan not approved asks git nothing', async () => {
  const asked: string[] = []
  const draft = { ...registeredPlan(), approved: null }
  const [none] = await readItems(engine({ [DRAFT]: REGISTERED }, { version: 1, items: [registeredPlan()] }, {}, () => NOTHING_MERGED, asked), ROOT)
  const [unapproved] = await readItems(engine({ [DRAFT]: REGISTERED }, { version: 1, items: [draft] }, {}, gitWithMerged, asked), ROOT)

  expect(none?.progress?.merged.size).toBe(0)
  expect(unapproved?.progress?.merged.size).toBe(0)
  expect(asked).toEqual([STRICT_ORIGIN_HEAD, MERGED_SPEC])
})

test('a git failure other than a missing ref or path is not taken for nothing merged', async () => {
  const broken = engine({ [DRAFT]: REGISTERED }, { version: 1, items: [registeredPlan()] }, {}, () => ({ exitCode: 128, stdout: '', stderr: 'fatal: not a git repository' }))

  await expect(readItems(broken, ROOT)).rejects.toThrow('fatal: not a git repository')
})

test('a git that cannot be asked for the default branch is not taken for a clone with none', async () => {
  const items = { version: 1, items: [registeredPlan()] }
  const failing = (line: string): GitReply => (line === STRICT_ORIGIN_HEAD ? { exitCode: 128, stdout: '', stderr: 'fatal: bad object' } : gitWithMerged(line))
  const timedOut = (line: string): GitReply => {
    if (line === STRICT_ORIGIN_HEAD) throw new Error('timed out')

    return gitWithMerged(line)
  }

  await expect(readItems(engine({ [DRAFT]: REGISTERED }, items, {}, failing), ROOT)).rejects.toThrow('fatal: bad object')
  await expect(readItems(engine({ [DRAFT]: REGISTERED }, items, {}, timedOut), ROOT)).rejects.toThrow('timed out')
})

test('a copy a link leads away from its place is left out with the reason, and so is a draft reached through a link', async () => {
  const other = `${FOLDER}/docs/plans/other/plan.md`
  const copy = await readItems(engine({ [DRAFT]: REGISTERED, [other]: tick(REGISTERED, 'T1') }, { version: 1, items: [registeredPlan()] }, { [COPY]: other }), ROOT)
  const draft = await readItems(engine({ [`${ROOT}/elsewhere.md`]: tick(REGISTERED, 'T1') }, { version: 1, items: [registeredPlan()] }, { [DRAFT]: `${ROOT}/elsewhere.md` }), ROOT)

  expect(copy[0]?.refusals).toEqual([`${COPY} is not the plan ${SLUG}: a link leads it to ${other}.`])
  expect(copy[0]?.progress?.tasks.some(task => task.done)).toBe(false)
  expect(draft[0]?.refusals).toEqual([`${DRAFT} is not the draft of ${SLUG}: a link leads it elsewhere.`])
  expect(draft[0]?.progress).toBeNull()
})

test('a stack based on a branch of the plan itself reads nothing from it: a push fills that ref and merges nothing', async () => {
  const plan = registeredPlan()
  const stacked = { ...plan, stacks: [plan.stacks[0], { ...plan.stacks[1], base: BOTTOM }] } as typeof plan
  const asked: string[] = []
  const git = (line: string): GitReply => (line.includes(`origin/${BOTTOM}:`) ? { exitCode: 0, stdout: 'blob1\n', stderr: '' } : line === 'git cat-file blob blob1' ? { exitCode: 0, stdout: tick(REGISTERED, 'T1'), stderr: '' } : NOTHING_MERGED)
  const [entry] = await readItems(engine({ [DRAFT]: REGISTERED }, { version: 1, items: [stacked] }, {}, git, asked), ROOT)

  expect(entry?.progress?.merged.size).toBe(0)
  expect(asked).toEqual([STRICT_ORIGIN_HEAD, MERGED_SPEC])
})
