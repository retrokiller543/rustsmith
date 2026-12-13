import { expect, test } from 'claude-code/testing'

import type { ActItem, PlanItem } from '../items/model'
import { reviewsKey } from '../items/review'
import { slug } from '../view/inbox'
import { EXCLUDE, ROOT, TREE, type TestEngine } from './fixtures'
import { entry, LIST, listing } from './git-kit'
import { ask, openInbox, pick, shownText, titles, write } from './inbox-kit'
import { ADD_BOTTOM, answer, begin, BOTTOM, changed, COMMIT, COPY, DRAFT, FOLDER, keptItems, PLAN, planItem, readyKey, registered, show, SLUG, unset, UPPER, work } from './items-kit'

const APPROVAL = 'Approve this plan: CSV export'
const ACT: ActItem = { kind: 'act', session: 's1', goal: 'fix it', issues: [], base: 'main', branch: { name: BOTTOM, tasks: [], worktree: FOLDER, pull: null }, handedOffAt: null }

/** The titles on the Needs you tab now. */
async function waiting($: TestEngine): Promise<string[]> {
  const ui = await openInbox($)
  const shown = await titles(ui)

  await ui.unmount()

  return shown
}

test('a plan goes from draft to a committed copy in its own worktree once the person approves it, and is frozen from then on', async ($, on) => {
  const trace = await begin($, on)

  expect(await work($, 'draft', { slug: SLUG, issues: ['#42'] })).toContain(DRAFT)
  expect(trace.files.get(EXCLUDE)).toContain('/.tasks/')
  expect(await work($, 'ready')).toContain('"CSV export" is in Needs you')
  expect(trace.notifications).toEqual([APPROVAL])

  await answer($, 0)
  expect(trace.prompts).toEqual([`My answers from the Needs you tab:\n\n- Plan ready: ${SLUG} ("CSV export"): Approve`])
  expect(await work($, 'approve')).toContain(FOLDER)

  const [plan] = registered(trace) as PlanItem[]

  expect(changed(trace.calls)).toEqual([ADD_BOTTOM, COMMIT])
  expect(trace.files.get(COPY)).toBe(PLAN)
  expect(plan).toMatchObject({ issues: ['#42'], approved: { at: expect.any(String) } })
  expect(plan?.stacks[0]?.branches.map(branch => branch.worktree)).toEqual([FOLDER, null])
  expect(await waiting($)).toEqual([])

  const broken = await $.tool.call({ tool: 'Edit', file_path: COPY, old_string: 'ends in a newline', new_string: 'ends somehow' })
  const ticked = await $.tool.call({ tool: 'Edit', file_path: COPY, old_string: '- [ ] **T1', new_string: '- [x] **T1' })

  expect(broken.deny).toContain('it is frozen: only ticks and the text under ## Deviations may change')
  expect(ticked.deny).toBeUndefined()
})

test('the item names the draft, its stacks and its tasks once its text is read', async ($, on) => {
  await begin($, on)
  await show($)

  const ui = await openInbox($)

  await ui.press({ key: `more-${slug(await readyKey(PLAN))}` })

  const text = await shownText(ui)

  expect(text).toContain(DRAFT)
  expect(text).toContain(`Stack 1 on main: ${BOTTOM} (T1) → ${UPPER} (T2)`)
  expect(text).toContain('T1 Writer · T2 Button')
  await ui.unmount()
})

test('approve is refused while the person has not answered, whatever the agent passes along', async ($, on) => {
  const trace = await begin($, on)

  expect(await work($, 'draft', { slug: SLUG })).toContain('Registered')
  expect(await work($, 'approve')).toContain('was not shown')
  await work($, 'ready')
  expect(await work($, 'approve', { answer: 'Approve', choice: 'Approve', isApproved: true })).toContain("waits on the person's answer")
  expect(changed(trace.calls)).toEqual([])
  expect(registered(trace)).toMatchObject([{ approved: null }])
})

test('an approval counts for the text the person saw: after an edit it is refused, and the item is gone until ready is called again', async ($, on) => {
  const trace = await begin($, on)

  await show($)
  await answer($, 0)
  trace.files.set(DRAFT, PLAN.replace('Button', 'Menu'))
  expect(await work($, 'approve')).toContain('changed after the person was shown it')
  expect(registered(trace)).toMatchObject([{ approved: null }])

  await work($, 'ready')
  expect(await waiting($)).toEqual([APPROVAL])
  expect(await work($, 'approve')).toContain("waits on the person's answer")

  trace.files.set(DRAFT, PLAN)
  expect(await waiting($)).toEqual([])
  expect(changed(trace.calls)).toEqual([])
})

test('an answer sent for a text that was shown again since is not kept, and the person is told', async ($, on) => {
  const trace = await begin($, on)

  await show($)

  const ui = await openInbox($)

  await pick(ui, await readyKey(), 0)
  trace.store.set(reviewsKey(ROOT), { version: 1, reviews: [{ slug: SLUG, digest: 'newer', text: PLAN, stacks: [], answer: null }] })
  await ui.press({ key: 'send' })
  await ui.unmount()

  expect(trace.toasts).toContain(`The plan ${SLUG} stays unanswered: its draft changed or it was shown again since; answer the new item`)
  expect(await work($, 'approve')).not.toContain(FOLDER)
})

test('"Let the agent decide" leaves a finished plan on the tab and approves nothing', async ($, on) => {
  const trace = await begin($, on)

  await show($)
  await ask($, 'Comma or semicolon?')

  const ui = await openInbox($)

  await ui.press({ key: 'yolo' })
  expect(await titles(ui)).toEqual([APPROVAL])
  await ui.unmount()
  expect(trace.prompts[0]).not.toContain(SLUG)
  expect(await work($, 'approve')).toContain("waits on the person's answer")
})

test('any answer but Approve sends the plan back with what the person said, and the same text can be shown again', async ($, on) => {
  await begin($, on)
  await show($)

  const ui = await openInbox($)

  await pick(ui, await readyKey(), 1)
  await write(ui, await readyKey(), 'approve only T1')
  await ui.press({ key: 'send' })
  await ui.unmount()

  expect(await work($, 'approve')).toContain('did not approve 2026-12-12-export; they answered "Changes needed — approve only T1"')
  expect(await waiting($)).toEqual([])
  await work($, 'ready')
  expect(await waiting($)).toEqual([APPROVAL])
})

test('a worktree that cannot be made leaves the plan approved, and approve finishes it later with the approved text', async ($, on) => {
  const trace = await begin($, on, { commands: { 'git worktree add': { exitCode: 128 } } })

  await show($)
  await answer($, 0)
  expect(await work($, 'approve')).toMatch(/is approved, but its worktree is not set up\. .*approve again to finish: .*not found$/)
  expect(registered(trace)).toMatchObject([{ approved: { at: expect.any(String) } }])

  trace.files.set(DRAFT, 'changed past the freeze')
  trace.commands['git worktree add'] = {}
  expect(await work($, 'approve')).toContain(FOLDER)
  expect(trace.files.get(COPY)).toBe(PLAN)
  expect(await work($, 'approve')).toContain('already approved and set up')
  expect(changed(trace.calls).filter(line => line.startsWith('git commit'))).toEqual([COMMIT])
})

test('a commit that fails leaves the plan approved, and approve commits it in the same worktree later', async ($, on) => {
  const trace = await begin($, on, { commands: { 'git commit': { exitCode: 1 } } })

  await show($)
  await answer($, 0)
  expect(await work($, 'approve')).toContain('git could not commit')
  trace.commands['git commit'] = {}
  trace.commands[LIST] = { stdout: listing(entry(ROOT, 'main'), entry(FOLDER, BOTTOM)) }
  expect(await work($, 'approve')).toContain(FOLDER)
  expect(changed(trace.calls)).toEqual([ADD_BOTTOM, COMMIT, COMMIT])
})

test('a plan whose bottom branch is checked out in the base checkout is not set up there', async ($, on) => {
  const trace = await begin($, on, { commands: { [LIST]: { stdout: listing(entry(ROOT, BOTTOM)) } } })

  await show($)
  await answer($, 0)
  expect(await work($, 'approve')).toContain(`is checked out in the main worktree ${ROOT}`)
  expect(changed(trace.calls)).toEqual([])
})

test('ready is refused, with the reason, for a draft that could not be built once it is frozen', async ($, on) => {
  const trace = await begin($, on, { commands: { 'git check-ref-format --branch feat/.hidden': { exitCode: 128, stderr: "fatal: 'feat/.hidden' is not a valid branch name\n" } } })
  const cases: [string, string, string][] = [
    ['## Tasks', '## Open questions\n\n- Comma or semicolon?\n\n## Tasks', 'open question'],
    [': T2', ': T9', '"T9" is not a task of the plan'],
    [UPPER, 'main', '"main" is both a branch and the base it would start from'],
    [UPPER, 'master', 'master is a protected branch'],
    [UPPER, 'release/1', 'release/1 is a protected branch'],
    [UPPER, 'origin/main', 'origin/main reads as a ref git keeps itself'],
    [UPPER, '--force', 'is not a plain branch name'],
    [UPPER, 'feat/.hidden', "'feat/.hidden' is not a valid branch name"],
    [UPPER, `${BOTTOM}/ui`, 'git cannot hold'],
    ['- **Stack 1**', '- **Stack 1**: base `origin/main`', 'write the base origin/main as main'],
    ['- **Stack 1**', '- **Stack 1**: base `mian`', 'neither on origin nor a local branch'],
  ]

  await work($, 'draft', { slug: SLUG })

  for (const [from, to, reason] of cases) {
    trace.files.set(DRAFT, PLAN.replace(from, to))
    expect(await work($, 'ready')).toContain(reason)
  }

  trace.files.delete(DRAFT)
  expect(await work($, 'ready')).toContain('is not written yet')
  expect(await waiting($)).toEqual([])
})

test('a stack may start from a branch of an earlier stack, which is not there yet', async ($, on) => {
  const second = `  1. \`${BOTTOM}\`: T1\n- **Stack 2**: base \`${BOTTOM}\`\n`
  const trace = await begin($, on, { files: { [DRAFT]: PLAN.replace(`  1. \`${BOTTOM}\`: T1\n`, second) } })

  expect(await show($)).toContain('is in Needs you')
  expect(trace.notifications).toEqual([APPROVAL])
})

test('without a known default branch a plan is not shown, also when it names its base', async ($, on) => {
  const trace = await begin($, on, { commands: { 'git symbolic-ref': { exitCode: 1 }, 'git symbolic-ref refs/remotes/origin/HEAD': { exitCode: 1 } } })

  expect(await show($)).toContain('run `git remote set-head origin --auto`')
  trace.files.set(DRAFT, PLAN.replace('- **Stack 1**', '- **Stack 1**: base `main`'))
  expect(await work($, 'ready')).toContain('run `git remote set-head origin --auto`')
  expect(await waiting($)).toEqual([])
})

test('a second plan waits until every task of the first but Review is ticked in one of its copies', async ($, on) => {
  const trace = await begin($, on, { dirs: { [FOLDER]: [] }, files: { [COPY]: PLAN.replace('[ ] **T1', '[x] **T1') }, store: keptItems([planItem()]) })

  expect(await work($, 'draft', { slug: 'next' })).toContain(`still works on the plan ${SLUG}`)
  trace.files.set(DRAFT, PLAN.replace('[ ] **T2', '[x] **T2'))
  expect(await work($, 'draft', { slug: 'next' })).toContain('Registered next')
  expect(registered(trace)).toMatchObject([{ slug: SLUG }, { slug: 'next' }])
})

test('a draft holds the place of the one plan until it is deleted', async ($, on) => {
  const trace = await begin($, on, { files: { [DRAFT]: '# An idea, no tasks yet\n' } })

  await work($, 'draft', { slug: SLUG })
  expect(await work($, 'draft', { slug: 'next' })).toContain(`delete ${DRAFT}`)
  trace.files.delete(DRAFT)
  expect(await work($, 'draft', { slug: 'next' })).toContain('Registered next')
  expect(registered(trace)).toMatchObject([{ slug: 'next' }])
})

test('draft refuses a name that is not one folder, is taken by another session, is approved, or is a plan already', async ($, on) => {
  const taken = planItem({ slug: 'taken', session: 's2', approved: null })

  await begin($, on, { files: { [`${ROOT}/docs/plans/old/plan.md`]: PLAN }, store: keptItems([taken, planItem()]) })

  for (const slug of ['../x', 'a/b', '..', '']) expect(await work($, 'draft', { slug })).toContain('folder name')

  expect(await work($, 'draft', { slug: 'taken' })).toContain('belongs to another session')
  expect(await work($, 'ready', { slug: 'taken' })).toContain('belongs to another session')
  expect(await work($, 'draft', { slug: SLUG })).toContain('already approved and frozen')
  expect(await work($, 'draft', { slug: 'old' })).toContain('exists already')
  expect(await work($, 'draft', { slug: 'x', issues: ['42'] })).toContain('not an issue reference')
})

test('a plan of another session waits in that session, not here', async ($, on) => {
  await begin($, on, { store: keptItems([planItem({ session: 's2', approved: null })]) })

  expect(await waiting($)).toEqual([])
})

test('start gives small work its own worktree from the default branch while a plan is active', async ($, on) => {
  const trace = await begin($, on, { store: keptItems([planItem()]) })
  const folder = `${ROOT}-worktrees/fix+tz`

  expect(await work($, 'start', { goal: 'Fix the\noffset', branch: 'fix/tz', issues: ['#7'] })).toContain(folder)
  expect(changed(trace.calls)).toEqual([`git worktree add -q --no-track -b fix/tz -- ${folder} refs/remotes/origin/main`])
  expect(registered(trace)[1]).toEqual({ ...ACT, goal: 'Fix the offset', issues: ['#7'], branch: { name: 'fix/tz', tasks: [], worktree: folder, pull: null } })
})

test('start takes a base that only exists here as the local branch', async ($, on) => {
  const trace = await begin($, on, { commands: { 'git show-ref --verify --quiet refs/heads/feat/a': {} } })

  await work($, 'start', { goal: 'g', branch: 'fix/tz', base: 'feat/a' })
  expect(changed(trace.calls)).toEqual([`git worktree add -q --no-track -b fix/tz -- ${ROOT}-worktrees/fix+tz refs/heads/feat/a`])
})

test('start is refused on a protected branch, a branch of other work, the base checkout and without a goal', async ($, on) => {
  const others: ActItem = { ...ACT, session: 's2', branch: { ...ACT.branch, name: 'fix/theirs' } }
  const trace = await begin($, on, {
    commands: { [LIST]: { stdout: listing(entry(ROOT, 'fix/here')) } },
    store: keptItems([planItem(), others]),
  })

  for (const branch of ['main', 'master', 'release/1']) expect(await work($, 'start', { goal: 'g', branch })).toContain('protected branch')

  expect(await work($, 'start', { goal: 'g', branch: UPPER })).toContain(`a branch of the plan ${SLUG}`)
  expect(await work($, 'start', { goal: 'g', branch: 'fix/theirs' })).toContain("another session's work")
  expect(await work($, 'start', { goal: 'g', branch: 'fix/here' })).toContain(`is checked out in the main worktree ${ROOT}`)
  expect(await work($, 'start', { goal: 'g', branch: 'fix/x', base: 'gone' })).toContain('neither on origin nor a local branch')
  expect(await work($, 'start', { branch: 'fix/x' })).toContain('needs goal and branch')
  expect(changed(trace.calls)).toEqual([])
  expect(registered(trace)).toHaveLength(2)
})

test('the worktree a branch is checked out in already is named on one line', async ($, on) => {
  const odd = '/elsewhere/a\nb'
  const branch = 'fix/tz'

  await begin($, on, {
    commands: { [LIST]: { stdout: listing(entry(ROOT, 'main'), entry(odd, branch)) } },
    commandsIn: { [odd]: { 'git symbolic-ref HEAD': { stdout: `refs/heads/${branch}\n` } } },
    dirs: { [odd]: [] },
  })

  expect(await work($, 'start', { goal: 'g', branch })).toContain(`${branch} is checked out in /elsewhere/a b, for: g`)
})

test("a plan takes over the branch of this session's small work", async ($, on) => {
  const trace = await begin($, on, {
    commands: { [LIST]: { stdout: listing(entry(ROOT, 'main'), entry(FOLDER, BOTTOM)) } },
    dirs: { [FOLDER]: [] },
    store: keptItems([ACT], null),
  })

  await show($)
  await answer($, 0)
  await work($, 'approve')
  expect(changed(trace.calls)).toEqual([COMMIT])
  expect(registered(trace)).toMatchObject([{ kind: 'plan', slug: SLUG }])
})

test('branch makes a later branch on top of the one below it, and records it', async ($, on) => {
  const trace = await begin($, on, { store: keptItems([planItem()]) })
  const folder = `${ROOT}-worktrees/feat+export-ui`

  expect(await work($, 'branch', { branch: UPPER })).toContain(folder)
  expect(changed(trace.calls)).toEqual([`git worktree add -q --no-track -b ${UPPER} -- ${folder} refs/heads/${BOTTOM}`])
  expect((registered(trace) as PlanItem[])[0]?.stacks[0]?.branches.map(branch => branch.worktree)).toEqual([FOLDER, folder])
})

test("branch takes over the branch of this session's small work too", async ($, on) => {
  const trace = await begin($, on, { store: keptItems([planItem(), { ...ACT, branch: { ...ACT.branch, name: UPPER } }]) })

  await work($, 'branch', { branch: UPPER })
  expect(registered(trace)).toMatchObject([{ kind: 'plan', slug: SLUG }])
})

test('branch is refused for a branch the plan does not declare, before the one below it, and before the approval', async ($, on) => {
  const trace = await begin($, on, { store: keptItems([unset()]) })

  expect(await work($, 'branch', { branch: 'feat/other' })).toContain('it declares feat/export-core, feat/export-ui')
  expect(await work($, 'branch', { branch: UPPER })).toContain(`builds on ${BOTTOM}, which has no worktree yet`)
  expect(await work($, 'branch', { branch: BOTTOM })).toContain('call work with action approve')
  trace.store.set(...(Object.entries(keptItems([planItem({ approved: null })]))[0] as [string, unknown]))
  expect(await work($, 'branch', { branch: UPPER })).toContain('is not approved yet')
  expect(changed(trace.calls)).toEqual([])
})

test('the base checkout is the main worktree, also for a session started in another one', async ($, on) => {
  const trace = await begin($, on, { cwd: TREE })

  expect(await work($, 'draft', { slug: SLUG })).toContain(DRAFT)
  expect(registered(trace)).toMatchObject([{ draft: DRAFT }])
})

test('beside a bare repository every action is refused in one sentence, and nothing is registered', async ($, on) => {
  const trace = await begin($, on, { commands: { [LIST]: { stdout: listing(['worktree /work/app.git', 'bare'], entry(ROOT, 'main')) } } })
  const inputs: [string, Record<string, unknown>][] = [['draft', { slug: SLUG }], ['ready', {}], ['approve', {}], ['branch', { branch: UPPER }], ['start', { goal: 'g', branch: 'fix/x' }]]

  for (const [action, input] of inputs) expect(await work($, action, input)).toContain(`The repository of ${ROOT} is bare`)

  expect(registered(trace)).toEqual([])
  expect(changed(trace.calls)).toEqual([])
})

test('a subagent cannot use the tool, and an unknown action is refused', async ($, on) => {
  const trace = await begin($, on)
  const byAgent = await $.tool.call({ tool: 'mcp__workflow__work', action: 'draft', slug: SLUG, agentId: 'a1' })

  expect(byAgent.text).toContain('belongs to the lead')
  expect(await work($, 'finish')).toContain('action must be one of draft, ready, approve, branch, start')
  expect(registered(trace)).toEqual([])
})

test('a second plan is refused, and the first stays registered, while the draft of the first is a link and may be written elsewhere', async ($, on) => {
  const elsewhere = `${ROOT}/elsewhere.md`
  const trace = await begin($, on, { files: { [elsewhere]: PLAN }, links: { [DRAFT]: elsewhere }, store: keptItems([planItem({ approved: null })], null) })

  expect(await work($, 'draft', { slug: 'next' })).toContain(`is not the draft of ${SLUG}: a link leads it elsewhere.`)
  expect(registered(trace)).toMatchObject([{ slug: SLUG }])
})
