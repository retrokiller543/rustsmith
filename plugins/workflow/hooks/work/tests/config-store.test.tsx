import { expect, test } from 'claude-code/testing'

import { parseConfig } from '../config/model'
import { CHECK, FILE, loadSkill, RUN, start, write } from './config-kit'
import { ROOT, type TestEngine, type TestOn } from './fixtures'
import { entry, LIST, listing } from './git-kit'
import { put } from './items-kit'

const GOOD = 'version = 1\n[checks]\ncommit = "make test"\n'
const ELSEWHERE = '/elsewhere'
const SECOND = 'version = 1\n[checks]\ncommit = "make other"\n'

/** Lets the engine's pending work run until a command has started, or for as many steps as a call can take. */
async function untilRun(calls: string[], line: string) {
  for (let step = 0; step < 1_000 && !calls.includes(line); step += 1) await Promise.resolve()
}

/** Calls `write_config` while its check is held, runs `meanwhile` once the check has started, then lets the check finish; what the call answered. */
async function writeWhileChecking($: TestEngine, on: TestOn, files: Record<string, string>, meanwhile: (files: Map<string, string>) => void) {
  let release = () => undefined as void
  const held = new Promise<void>(resolve => void (release = resolve))
  const host = await start($, on, { files, commands: { 'sh -c make test': {} }, holds: { 'sh -c make test': held } })

  await loadSkill($)

  const answer = write($, { commit: 'make test' })

  await untilRun(host.calls, 'sh -c make test')
  meanwhile(host.files)
  release()

  return { answer: await answer, files: host.files }
}

test('a config reached through a linked .claude folder is neither read nor written, and the reason says what to do', async ($, on) => {
  const { files } = await start($, on, { links: { [`${ROOT}/.claude`]: `${ELSEWHERE}/.claude` }, dirs: { [`${ELSEWHERE}/.claude`]: [] } })

  await loadSkill($)

  const refused = await write($, { commit: '' })

  expect(refused).toContain('is reached through a link')
  expect(refused).toContain('replace the link')
  expect(files.has(FILE)).toBe(false)
  expect(files.has(`${ELSEWHERE}/.claude/workflow.toml`)).toBe(false)
})

test('a linked workflow.toml is never read or written through', async ($, on) => {
  const target = `${ELSEWHERE}/target.toml`
  const linked = await start($, on, { files: { [FILE]: GOOD, [target]: GOOD }, links: { [FILE]: target } })

  await loadSkill($)
  expect(await write($, { commit: '' })).toContain('is reached through a link')
  expect(linked.files.get(target)).toBe(GOOD)
})

test('a link where the temporary file goes is removed itself, and nothing is written through it', async ($, on) => {
  const target = `${ELSEWHERE}/stolen`
  const { files } = await start($, on, { links: { [`${FILE}.tmp`]: target }, commands: { [RUN]: {} } })

  await loadSkill($)
  expect(await write($)).toContain(`Wrote ${FILE}`)
  expect(parseConfig(files.get(FILE) ?? '')).toMatchObject({ checks: { commit: CHECK } })
  expect(files.has(target)).toBe(false)
})

test('a temporary file that something else makes between its removal and the write refuses the write', async ($, on) => {
  const { files } = await start($, on, { concurrent: { path: `${FILE}.tmp`, text: 'theirs' } })

  await loadSkill($)
  expect(await write($, { commit: '' })).toContain('made by something else')
  expect(files.has(FILE)).toBe(false)
  expect(files.get(`${FILE}.tmp`)).toBe('theirs')
})

for (const [name, before, change, after] of [
  ['appears', {}, (files: Map<string, string>) => files.set(FILE, SECOND), SECOND],
  ['changes', { [FILE]: GOOD }, (files: Map<string, string>) => files.set(FILE, SECOND), SECOND],
  ['goes away', { [FILE]: GOOD }, (files: Map<string, string>) => files.delete(FILE), undefined],
] as const) {
  test(`a config that ${name} while the check runs is not written over, and the agent is told to call again`, async ($, on) => {
    const { answer, files } = await writeWhileChecking($, on, before, change)

    expect(answer).toContain('changed while the check ran')
    expect(answer).toContain('Call write_config again')
    expect(files.get(FILE)).toBe(after)
  })
}

test('a folder outside every repository has no base checkout, so nothing is written', async ($, on) => {
  const { files } = await start($, on, { commands: { [LIST]: { exitCode: 128, stderr: 'fatal: not a git repository' } } })

  await loadSkill($)
  expect(await write($, { commit: '' })).toContain('could not name the repository')
  expect(files.has(FILE)).toBe(false)
})

test('a setup run from a task worktree writes into the base checkout, and runs the check there', async ($, on) => {
  const tree = '/work/app-worktrees/feat+x'
  const { files, calls } = await start($, on, { cwd: tree, dirs: { [tree]: [] }, commands: { [LIST]: { stdout: listing(entry(ROOT, 'main'), entry(tree, 'feat/x')) } }, commandsIn: { [ROOT]: { [RUN]: {} } } })

  await loadSkill($)
  expect(await write($)).toContain(`Wrote ${FILE}`)
  expect([...files.keys()].filter(path => path.startsWith(tree))).toEqual([])
  expect(parseConfig(files.get(FILE) ?? '')).toMatchObject({ checks: { commit: CHECK } })
  expect(calls).toContain(RUN)
})

test('a base checkout whose path has an invisible character is refused', async ($, on) => {
  const odd = `${ROOT}​`
  const { files } = await start($, on, { commands: { [LIST]: { stdout: listing(entry(odd, 'main')) } } })

  await loadSkill($)
  expect(await write($, { commit: '' })).toContain('path')
  expect([...files.keys()].filter(path => path.startsWith(odd))).toEqual([])
})

test('a config file with a byte order mark and CRLF line ends is read, and written back without them', async ($, on) => {
  const { files } = await start($, on, { files: { [FILE]: `﻿version = 1\r\n[checks]\r\ncommit = "make test"\r\n` }, commands: { 'sh -c make test': {} } })

  await loadSkill($)
  expect(await write($, {})).toContain(`Wrote ${FILE}`)
  expect(parseConfig(files.get(FILE) ?? '')).toMatchObject({ checks: { commit: 'make test' } })
  expect(files.get(FILE)).not.toContain('\r')
})

test('a Write of the file a linked workflow.toml leads to is refused', async ($, on) => {
  const target = `${ELSEWHERE}/target.toml`

  await start($, on, { files: { [FILE]: GOOD, [target]: GOOD }, links: { [FILE]: target } })
  expect(await put($, target, 'x')).toContain('the project\'s config')
})
