import { afterEach, expect, test } from 'bun:test'
import * as fs from 'node:fs'
import * as path from 'node:path'

import { engine, git, PLAN_PATH, removeFolders, repository, worktreeOf } from './real-git-kit'

const { frozenRefusal } = await import('../hooks/work/items/guard')
const { itemsKey } = await import('../hooks/work/items/registry')
const { reviewsKey } = await import('../hooks/work/items/review')
const { board } = await import('../hooks/work/state')

afterEach(removeFolders)

/**
 * Checks the freeze of an approved plan against real repositories. Run it from the repository root with
 * `bun test --no-install ./plugins/workflow/checks/real-freeze.ts`.
 */

test('an approved plan stays frozen when files beside it or above it make a repository of their own, and is not frozen beside a bare one', async () => {
  const { root, repo } = repository()
  const tree = await worktreeOf(repo, 'feat/a')
  const draft = `${repo}/.tasks/drafts/p/plan.md`
  const text = '# P\n\n**Branch:** feat/a\n\n## Tasks\n\n- [ ] **T1 — One** — done when: x\n'
  const item = { kind: 'plan', session: 's', slug: 'p', draft, issues: [], stacks: [], approved: { digest: 'd', at: 'then' }, handedOffAt: null }
  const review = { slug: 'p', digest: 'd', text, stacks: [], answer: null, isWithdrawn: false }
  const $ = engine({ stored: { [itemsKey(repo)]: { version: 1, items: [item] }, [reviewsKey(repo)]: { version: 1, reviews: [review] } } })
  const write = (file: string, content: string) => frozenRefusal($, { tool: 'Write', file_path: file, content })

  git(root, 'clone', '-q', '--bare', repo, `${root}/lib.git`)
  git(`${root}/lib.git`, 'worktree', 'add', '-q', `${root}/lib`, 'master')
  board.checkouts = [{ repo: `${root}/lib` }] as typeof board.checkouts

  for (const [file, above] of [[`${tree}/${PLAN_PATH}`, `${tree}/docs`], [draft, `${repo}/.tasks`]] as const) {
    const folder = path.dirname(file)

    fs.mkdirSync(folder, { recursive: true })

    for (const isBare of [null, false, true]) {
      if (isBare !== null) {
        for (const name of ['objects', 'refs']) fs.mkdirSync(`${folder}/${name}`, { recursive: true })

        fs.writeFileSync(`${folder}/HEAD`, 'ref: refs/heads/master\n')
        fs.writeFileSync(`${folder}/config`, `[core]\n\tbare = ${isBare}\n`)
        expect(git(folder, 'rev-parse', '--absolute-git-dir')).toBe(folder)
      }

      expect((await write(file, `${text}more\n`))?.deny).toContain('it is frozen')
      expect(await write(file, text.replace('[ ]', '[x]'))).toBeNull()
    }

    fs.rmSync(folder, { recursive: true })
    git(above, 'init', '-q')
    expect((await write(file, `${text}more\n`))?.deny).toContain('it is frozen')
  }

  expect(await write(`${root}/lib/${PLAN_PATH}`, 'x')).toBeNull()
})
