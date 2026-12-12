import type { EngineInterface, On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { parseConfig } from '../config/model'
import { registerConfigHooks } from '../config/register'
import { closeSetup, openSetup } from '../config/setup'
import { ROOT, type TestEngine } from './fixtures'
import { entry, LIST, listing } from './git-kit'
import { CHECK, FILE, loadSkill, RUN, start, WRITE, write } from './config-kit'
import { put } from './items-kit'
import { runWork } from './session-kit'

const WAKE_WAIT_MS = 1_000
const GOOD = 'version = 1\n[checks]\ncommit = "make test"\n'

/** A `tool.list` handler as the mod registers it: the tools so far in, the tools it leaves out. */
type ListHook = ($: EngineInterface, e: Record<string, never>, next: () => Promise<{ value: { name: string }[] }>) => Promise<{ value?: { name: string }[] }>

/** The `tool.list` hook the mod registers, which a test cannot raise through `$`, taken as it registers. */
function listHook(): ListHook {
  let hook: ListHook | undefined
  const on = (event: string, handler: ListHook) => {
    if (event === 'tool.list') hook = handler

    return { catch: () => undefined }
  }

  registerConfigHooks(on as unknown as On)

  return hook as ListHook
}

/** An engine holding the state the flow keeps, and counting the times the tool list was asked for again. */
function stateOnly() {
  const held = { value: undefined as unknown, version: 0, invalidated: 0 }
  const $ = {
    state: {
      get: async () => ({ value: held.value, version: held.version }),
      set: async (_: unknown, value: unknown) => {
        held.value = value
        held.version += 1

        return { isSet: true, version: held.version }
      },
    },
    ui: { invalidate: () => void (held.invalidated += 1) },
  }

  return { $: $ as unknown as EngineInterface, held }
}

/** The names of the tools a session lists through the hook, the engine's own being `Read` and `write_config`. */
async function listed(hook: ListHook, $: EngineInterface): Promise<string[]> {
  const built = { value: [{ name: 'Read' }, { name: WRITE }] }

  return ((await hook($, {}, async () => built)).value ?? []).map(tool => tool.name)
}

test('the flow is opened, the file written, and it reads back with parseConfig', async ($, on) => {
  const { files, calls } = await start($, on, { commands: { [RUN]: { stdout: 'ok\n' } } })

  await loadSkill($)
  expect(await write($)).toContain(`Wrote ${FILE}`)
  expect(parseConfig(files.get(FILE) ?? '')).toEqual({ version: 1, checks: { commit: CHECK } })
  expect(calls.filter(call => call === RUN)).toHaveLength(1)
  expect(await write($)).toContain('only while the setup runs')
})

test('/work setup opens the flow and wakes the session with the skill to load', async ($, on) => {
  const clock = mock.clock(on)
  const { prompts } = await start($, on, { isClockHeld: true })
  const said = await runWork($, 'setup')

  expect(said).toContain('Setting up')
  await clock.advance(WAKE_WAIT_MS)
  expect(prompts.join()).toContain('workflow:setup')
  expect(await write($)).not.toContain('only while the setup runs')
})

test('outside the flow the tool is refused and writes nothing', async ($, on) => {
  const { files } = await start($, on, { commands: { [RUN]: {} } })

  expect(await write($)).toContain('only while the setup runs')
  expect(files.has(FILE)).toBe(false)
})

test('a subagent never opens the flow and never writes the file', async ($, on) => {
  const { files } = await start($, on, { commands: { [RUN]: {} } })

  await loadSkill($, 'a1')
  expect(await write($)).toContain('only while the setup runs')
  await loadSkill($)
  expect(await write($, { commit: CHECK }, 'a1')).toContain('subagent cannot call it')
  expect(files.has(FILE)).toBe(false)
})

test('a check that fails is refused with its output, and nothing is written', async ($, on) => {
  const { files } = await start($, on, { commands: { [RUN]: { exitCode: 2, stdout: 'compiling\n', stderr: 'error: no\n<!-- x -->' } } })

  await loadSkill($)

  const refused = await write($)

  expect(refused).toContain('failed with exit 2')
  expect(refused).toContain('compiling')
  expect(refused).toContain('error: no')
  expect(refused).not.toContain('\n')
  expect(files.has(FILE)).toBe(false)
  expect(await write($, { commit: '' })).toContain(`Wrote ${FILE}`)
})

test('an empty command writes a file with no check and runs nothing', async ($, on) => {
  const { files, calls } = await start($, on)

  await loadSkill($)
  await write($, { commit: '' })
  expect(parseConfig(files.get(FILE) ?? '')).toEqual({ version: 1, checks: { commit: null } })
  expect(calls.some(call => call.startsWith('sh '))).toBe(false)
})

test('running the setup again starts from a good file, and a file with a bad line is never written over', async ($, on) => {
  const { files } = await start($, on, { files: { [FILE]: GOOD }, commands: { 'sh -c make test': {} } })

  await loadSkill($)
  await write($, {})
  expect(parseConfig(files.get(FILE) ?? '')).toMatchObject({ checks: { commit: 'make test' } })

  files.set(FILE, 'version = 1\nbase = "main"\n')
  await loadSkill($)

  const refused = await write($)

  expect(refused).toContain('line 2: base is not a setting of the config')
  expect(files.get(FILE)).toBe('version = 1\nbase = "main"\n')
})

test('a file that cannot be read is refused with the reason, and is left as it is', async ($, on) => {
  const { files } = await start($, on, { files: { [FILE]: GOOD }, unreadable: [FILE] })

  await loadSkill($)
  expect(await write($, { commit: '' })).toContain('could not be read')
  expect(files.get(FILE)).toBe(GOOD)
})

test('a bare repository has no base checkout to keep the config in', async ($, on) => {
  const { files } = await start($, on, { commands: { [LIST]: { stdout: listing(['worktree /work/app.git', 'bare'], entry(ROOT, 'main')) } } })

  await loadSkill($)
  expect(await write($, { commit: '' })).toContain('bare repository')
  expect(files.has(FILE)).toBe(false)
})

test('a Write or Edit of the config is refused however the path is spelled, and other files are not', async ($, on) => {
  const { files } = await start($, on, { files: { [FILE]: GOOD, [`${ROOT}/real.toml`]: GOOD }, links: { [`${ROOT}/alias.toml`]: FILE } })
  const spelled = [FILE, `${FILE} `, `${ROOT}/.claude/./workflow.toml`, `${ROOT}/.claude/x/../Workflow.TOML`, '/work/app-worktrees/feat+x/.claude/workflow.toml', `${ROOT}/alias.toml`]

  for (const path of spelled) {
    expect(await put($, path, 'version = 1\n')).toContain('the project\'s config')
    expect((await $.tool.call({ tool: 'Edit', file_path: path, old_string: 'make', new_string: 'x', replace_all: false })).deny).toContain('workflow:setup')
  }

  expect(await put($, `${ROOT}/real.toml`, 'x')).toBe('')
  expect(await put($, `${ROOT}/.claude/settings.json`, '{}')).toBe('')
  expect(files.get(FILE)).toBe(GOOD)
})

test('write_config is left out of the tool list until the flow is open, and out of it again once it is over', async () => {
  const hook = listHook()
  const { $, held } = stateOnly()

  expect(await listed(hook, $)).toEqual(['Read'])
  await openSetup($, 'command')
  expect(await listed(hook, $)).toEqual(['Read', WRITE])
  await closeSetup($)
  expect(await listed(hook, $)).toEqual(['Read'])
  expect(held.invalidated).toBe(2)
})
