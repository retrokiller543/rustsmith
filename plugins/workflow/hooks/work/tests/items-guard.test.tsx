import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { textsAfter } from '../items/freeze'
import { itemsKey } from '../items/registry'
import { register } from '../register'
import { draftPath } from '../tasks/plan-path'
import { COMMON_DIR, HOME, ROOT, type TestEngine } from './fixtures'
import { entry, LIST, listing, oldGit } from './git-kit'
import { begin, COPY, DRAFT, keptItems, PLAN, planItem, SLUG } from './items-kit'

const FORBIDDEN = PLAN.replace('Each row', 'No row')
const ALLOWED = `${PLAN.replace('[ ] **T1', '[x] **T1')}\n## Deviations\n\n- **T1:** renamed\n`
const FROZEN = 'it is frozen'

/** Writes a file through the Write tool; the refusal, or '' when it went through. */
async function put($: TestEngine, path: string, content: string): Promise<string> {
  const { deny } = await $.tool.call({ tool: 'Write', file_path: path, content })

  return deny ?? ''
}

/** Edits a file through the Edit tool; the refusal, or '' when it went through. */
async function edit($: TestEngine, path: string, old_string: string, new_string: string, replace_all = false): Promise<string> {
  const { deny } = await $.tool.call({ tool: 'Edit', file_path: path, old_string, new_string, replace_all })

  return deny ?? ''
}

/** A `.catch` handler as `toolHooks` calls it. */
type Failed = ($: unknown, e: { file_path: string }, next: unknown) => unknown

/**
 * The mod's `tool.call` hooks in the order it registers them, since the engine asks the first one's `.catch` when any
 * of them fails: the tool each matches (null: all), and what that `.catch` answers for a file when a hook threw.
 */
function toolHooks() {
  const hooks: { tool: unknown; failed: (file_path: string, called: boolean) => unknown }[] = []
  const on = (event: string, matcher: unknown) => ({
    catch: (handler: Failed) => {
      const next = (called: boolean) => Object.assign(() => 'went on', { called, error: { kind: 'throw', message: 'general hook broke', budget: 1_000 } })
      const tool = typeof matcher === 'object' && matcher !== null && 'tool' in matcher ? matcher.tool : null

      if (event === 'tool.call') hooks.push({ tool, failed: (file_path, called) => handler(null, { file_path }, next(called)) })
    },
  })

  register(on as unknown as On, undefined as never)

  return hooks
}

test('work items a newer version stored keep every plan.md from being written, since one may be approved, and no other file', async ($, on) => {
  await begin($, on, { store: { [itemsKey(ROOT)]: { version: 2, items: [planItem()] } } })

  expect(await put($, DRAFT, FORBIDDEN)).toContain(`may be an approved plan, and that could not be checked: the work items of ${ROOT} are stored`)
  expect(await put($, `${ROOT}/README.md`, 'x')).toBe('')
})

test('the draft and every copy of an approved plan take ticks and deviations, and nothing else', async ($, on) => {
  await begin($, on, { files: { [COPY]: PLAN }, store: keptItems([planItem()]) })

  for (const path of [DRAFT, COPY, `${ROOT}/docs/plans/${SLUG}/plan.md`, `/elsewhere/tree/docs/plans/${SLUG}/plan.md`]) {
    expect(await put($, path, FORBIDDEN)).toContain(FROZEN)
    expect(await put($, path, ALLOWED)).toBe('')
  }

  expect(await edit($, COPY, 'Each row', 'No row')).toContain('## Deviations may change')
  expect(await edit($, COPY, '[ ]', '[x]', true)).toBe('')
  expect(await edit($, COPY, 'not in the plan', 'x')).toContain('not in it as given')
})

test('a copy that drifted from the approved text can only be brought back', async ($, on) => {
  await begin($, on, { files: { [COPY]: FORBIDDEN }, store: keptItems([planItem()]) })

  expect(await edit($, COPY, '[ ] **T1', '[x] **T1')).toContain(FROZEN)
  expect(await edit($, COPY, 'No row', 'Each row')).toBe('')
})

test('a path is judged as the tools open it: trimmed, its segments collapsed, and without regard to case', async ($, on) => {
  const capital = planItem({ slug: 'Export', draft: draftPath(ROOT, 'Export') })

  await begin($, on, { files: { [COPY]: PLAN }, store: keptItems([planItem(), capital]) })
  expect(await put($, `${ROOT}/docs/plans/export/plan.md`, FORBIDDEN)).toContain(FROZEN)

  const spelled = [DRAFT, COPY].flatMap(path => [`${path} `, `${path}\n`, `${path}\u00a0`, ` ${path}`, `${path}/.`, `${path}/x/..`, path.replace('plan.md', 'PLAN.md')])

  for (const path of [...spelled, COPY.replace('docs/plans', 'Docs/Plan\u017f'), DRAFT.replace('.tasks/drafts', '.tasks/Drafts')]) {
    expect(await put($, path, FORBIDDEN)).toContain(FROZEN)
    expect(await edit($, path, 'Each row', 'No row')).toMatch(/it is frozen|could not be checked/)
  }
})

test('a plan of a repository that is not on the board is frozen too, its draft and its copies', async ($, on) => {
  const repo = '/away/b'
  const draft = draftPath(repo, SLUG)
  const copy = `/away/b-worktrees/x/docs/plans/${SLUG}/plan.md`
  const inside = { [LIST]: { stdout: listing(entry(repo, 'main')) }, [COMMON_DIR]: { stdout: `${repo}/.git\n` } }
  const away = Object.fromEntries(Object.entries(keptItems([planItem({ draft })])).map(([key, value]) => [key.replace(ROOT, repo), value]))

  await begin($, on, {
    dirs: { [`${repo}/.tasks`]: [], '/away/b-worktrees/x': [] },
    commandsIn: { [`${repo}/.tasks`]: inside, '/away/b-worktrees/x': inside, [repo]: inside },
    store: away,
  })

  for (const path of [draft, copy]) {
    expect(await put($, path, FORBIDDEN)).toContain(FROZEN)
    expect(await put($, path, ALLOWED)).toBe('')
  }
})

test('a plan.md in a repository git cannot name is refused, and one outside every repository is not', async ($, on) => {
  const failed = { [LIST]: { exitCode: 128, stderr: 'fatal: cannot open' } }
  const path = `/plain/docs/plans/${SLUG}/plan.md`

  await begin($, on, { dirs: { '/broken/docs': [], '/plain': [] }, gitDirs: ['/broken'], commandsIn: { '/broken/docs': failed, '/plain': failed }, store: keptItems([planItem()]) })

  expect(await put($, '/broken/docs/plans/p/plan.md', 'x')).toContain('could not be checked')
  expect(await put($, '/plain/plan.md', 'x')).toBe('')
  expect(await put($, path, FORBIDDEN)).toBe('')
})

test('files that make the folder of a plan, or one above it, a repository of its own do not thaw the plan', async ($, on) => {
  const folders = [`${ROOT}/docs/plans/${SLUG}`, `${ROOT}/docs`, DRAFT.slice(0, -'/plan.md'.length)]
  const fakes = folders.map((folder, at) => [folder, { [LIST]: { stdout: listing(at === 1 ? [`worktree ${folder}`, 'bare'] : entry(folder, 'main')) }, [COMMON_DIR]: { stdout: `${folder}\n` } }])

  await begin($, on, { dirs: Object.fromEntries(folders.map(folder => [folder, []])), commandsIn: Object.fromEntries(fakes), store: keptItems([planItem()]) })

  for (const path of [`${ROOT}/docs/plans/${SLUG}/plan.md`, DRAFT]) {
    expect(await put($, path, FORBIDDEN)).toContain(FROZEN)
    expect(await put($, path, ALLOWED)).toBe('')
  }
})

test('the freeze works with a git that does not know -z, and leaves other plans alone there', async ($, on) => {
  await begin($, on, { gitDirs: [ROOT], commands: oldGit(listing(entry(ROOT, 'main'))), store: keptItems([planItem()]) })

  expect(await put($, DRAFT, FORBIDDEN)).toContain(FROZEN)
  expect(await put($, `${ROOT}/docs/plans/old/plan.md`, FORBIDDEN)).toBe('')
})

test('a plan.md beside a bare repository is an ordinary file', async ($, on) => {
  const tree = '/away/tree'
  const bare = { [LIST]: { stdout: listing(['worktree /away/app.git', 'bare'], entry(tree, 'main')) }, [COMMON_DIR]: { stdout: '/away/app.git\n' } }

  await begin($, on, { dirs: { [tree]: [] }, gitDirs: [tree], commandsIn: { [tree]: bare }, store: keptItems([planItem()]) })

  for (const path of [`${tree}/docs/plans/${SLUG}/plan.md`, draftPath(tree, SLUG), `${tree}/plan.md`]) expect(await put($, path, FORBIDDEN)).toBe('')
})

test('a frozen plan is found through a link, a relative path, a home path and dot segments', async ($, on) => {
  const link = '/elsewhere/notes.md'
  const alias = `${ROOT}/alias/plan.md`
  const folder = '/elsewhere/current'
  const drafts = DRAFT.slice(0, -'/plan.md'.length)

  await begin($, on, { files: { [COPY]: PLAN, [link]: PLAN, [alias]: PLAN }, links: { [link]: COPY, [alias]: DRAFT, [folder]: drafts }, dirs: { [drafts]: [] }, store: keptItems([planItem()]) })

  for (const path of [link, alias, `${folder}/plan.md`, `.tasks/drafts/${SLUG}/plan.md`, `${ROOT}/src/../docs/plans/${SLUG}/plan.md`, `~/app/docs/plans/${SLUG}/plan.md`]) {
    expect(await put($, path, FORBIDDEN)).toContain(FROZEN)
  }
})

test('an unapproved plan, one no item names, another repository and other files are not frozen', async ($, on) => {
  const other = `${HOME}/other`

  await begin($, on, {
    dirs: { [other]: [] },
    commandsIn: { [other]: { [COMMON_DIR]: { stdout: `${other}/.git\n` }, [LIST]: { stdout: listing(entry(other, 'main')) } } },
    store: keptItems([planItem(), planItem({ slug: 'draft', draft: `${ROOT}/.tasks/drafts/draft/plan.md`, approved: null })]),
  })

  for (const path of [`${ROOT}/.tasks/drafts/draft/plan.md`, `${ROOT}/docs/plans/old/plan.md`, `${other}/docs/plans/${SLUG}/plan.md`, `${ROOT}/docs/plans/${SLUG}/notes.md`]) {
    expect(await put($, path, FORBIDDEN)).toBe('')
  }
})

test('a frozen plan that cannot be judged is refused: unreadable, or its approved text lost', async ($, on) => {
  const trace = await begin($, on, { files: { [COPY]: PLAN }, unreadable: [COPY], store: keptItems([planItem()]) })

  expect(await edit($, COPY, '[ ] **T1', '[x] **T1')).toContain('could not be checked')

  for (const [key, value] of Object.entries(keptItems([planItem()], null))) trace.store.set(key, value)

  expect(await put($, COPY, PLAN)).toContain(`could not be found to compare with. Write exactly that text to ${DRAFT}`)
})

test('a store that cannot be read refuses a plan and lets other files through', async ($, on) => {
  await begin($, on, { brokenStore: 'store locked' })

  expect(await put($, DRAFT, PLAN)).toContain('could not be checked')
  expect(await put($, `${ROOT}/src/a.ts`, 'x')).toBe('')
})

test('when another tool hook of the mod fails, a file named plan.md is refused and every other one goes through', () => {
  const hooks = toolHooks()

  expect(hooks.map(hook => hook.tool).slice(0, 2)).toEqual(['Write', 'Edit'])

  for (const { failed } of hooks.slice(0, 2)) {
    expect(failed(COPY, false)).toEqual({ deny: `${COPY} may be an approved plan, and that could not be checked: general hook broke.` })

    for (const path of ['plan.md', `${COPY} `, `${COPY}\n`, `${COPY}\u00a0`, ` ${COPY}`, `${COPY}/.`, `${COPY}/x/..`, COPY.replace('plan.md', 'Plan.md')]) {
      expect(failed(path, false)).toMatchObject({ deny: expect.any(String) })
    }

    expect(failed(`${ROOT}/src/a.ts`, false)).toBe('went on')
    expect(failed(`${ROOT}/docs/my-plan.md`, false)).toBe('went on')
    expect(failed(COPY, true)).toBe('went on')
  }
})

test('an edit is judged by the text it leaves, with the line break a deletion may take along', () => {
  expect(textsAfter('a b a', { old_string: 'a', new_string: '$&' })).toEqual(['$& b a'])
  expect(textsAfter('a b a', { old_string: 'a', new_string: 'c', replace_all: true })).toEqual(['c b c'])
  expect(textsAfter('- x\n## Next', { old_string: 'x', new_string: '' })).toEqual(['- \n## Next', '- ## Next'])
  expect(textsAfter('a', { old_string: 'b', new_string: 'c' })).toEqual([])
})
