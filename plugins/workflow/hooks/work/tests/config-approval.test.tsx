import { expect, mock, test } from 'claude-code/testing'

import { CHECK, FILE, loadSkill, RUN, start, WRITE, write } from './config-kit'
import { ROOT, type TestEngine, type TestOn } from './fixtures'
import { runWork } from './session-kit'
import { ask } from './inbox-kit'

const CONTINUE = 'Go on with the setup'
const TURN = { answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' } as const

/** Asks the engine whether `write_config` may run with this input, as it does before a call. */
function check($: TestEngine, commit: string, id = 'u1') {
  return $.tool.check({ tool: WRITE, input: { commit }, tool_use_id: id })
}

/** Ends a turn of the main conversation. */
async function endTurn($: TestEngine) {
  await $.turn.complete(TURN)
}

test('a command no rule covers is asked about, with the whole command, the checkout and what saving means', async ($, on) => {
  const { rules } = await start($, on, {}, { decision: 'ask' })

  await loadSkill($)

  const verdict = await check($, CHECK)

  expect(verdict.decision).toBe('ask')
  expect(verdict.reason).toContain(CHECK)
  expect(verdict.reason).toContain(`in ${ROOT}`)
  expect(verdict.reason).toContain(`now in ${ROOT}`)
  expect(verdict.reason).toContain('later in the worktree of the task, on the files the implementer changed, before every implementer commit without asking again')
  expect(rules.asked).toEqual([CHECK])
})

test('a command an allow rule covers is not asked about, and a deny rule refuses it so that nothing runs', async ($, on) => {
  const { rules, calls, files } = await start($, on, { commands: { [RUN]: {} } })

  await loadSkill($)
  expect((await check($, CHECK)).decision).toBe('allow')

  rules.rule = { decision: 'deny', reason: 'rm is denied' }

  const verdict = await check($, CHECK)

  expect(verdict).toMatchObject({ decision: 'deny', reason: 'rm is denied' })
  expect(await write($)).toContain('rm is denied')
  expect(calls.some(call => call.startsWith('sh '))).toBe(false)
  expect(files.has(FILE)).toBe(false)
})

test('no command to run keeps the verdict of the engine, and a refusal of the tool is a deny', async ($, on) => {
  const { rules } = await start($, on, {}, { decision: 'ask' })

  rules.other = { decision: 'ask' }
  expect((await check($, CHECK)).decision).toBe('deny')
  await loadSkill($)
  expect((await check($, '')).decision).toBe('ask')
  expect(rules.asked).toEqual([])
  expect((await $.tool.check({ tool: WRITE, input: { commit: CHECK }, agentId: 'a1' })).reason).toContain('subagent')
})

test('a command that changed after it was shown, or was never shown, is refused and nothing runs', async ($, on) => {
  const { calls, files } = await start($, on, { commands: { [RUN]: {}, 'sh -c other': {} } })

  await loadSkill($)
  await check($, CHECK)
  expect((await $.tool.run({ tool: WRITE, tool_use_id: 'u1', commit: 'other' })).deny).toContain('changed after the person was shown it')
  expect((await $.tool.run({ tool: WRITE, tool_use_id: 'never', commit: CHECK })).deny).toContain('or it was not shown')
  expect((await $.tool.run({ tool: WRITE, tool_use_id: 'u1', commit: CHECK })).deny).toContain('or it was not shown')
  expect(calls.some(call => call.startsWith('sh '))).toBe(false)
  expect(files.has(FILE)).toBe(false)
})

test('a command with a line break, a control or an invisible character is refused', async ($, on) => {
  const { calls } = await start($, on)

  await loadSkill($)

  for (const command of ['a\nb', 'a\rb', 'a\u0007b', 'a​b', 'a‮b', 'a\tb', 'a b', 'a\u3000b', 'a\u034fb', 'a\u00adb', 'a\u{e0061}b']) {
    expect((await check($, command)).decision).toBe('deny')
    expect(await write($, { commit: command })).toContain('one line')
  }

  expect(calls.some(call => call.startsWith('sh '))).toBe(false)
})

test('a check that passes is written however much it printed', async ($, on) => {
  const { files } = await start($, on, { commands: { [RUN]: { exitCode: 0, stdout: 'x', isTruncated: true } } })

  await loadSkill($)
  expect(await write($)).toContain(`Wrote ${FILE}`)
  expect(files.has(FILE)).toBe(true)
})

test('the skill opening the setup wakes the session once after the turn, and not after the next', async ($, on) => {
  const { prompts } = await start($, on)

  await loadSkill($)
  await endTurn($)
  expect(prompts.filter(text => text.includes(CONTINUE))).toHaveLength(1)
  await endTurn($)
  expect(prompts.filter(text => text.includes(CONTINUE))).toHaveLength(1)
})

test('a subagent turn, or an open question, or a closed flow, wakes nothing', async ($, on) => {
  const { prompts } = await start($, on)

  await endTurn($)
  await loadSkill($)
  await $.turn.complete({ ...TURN, agentId: 'a1' })
  await ask($, 'Which command?')
  await endTurn($)
  expect(prompts).toEqual([])
})

test('/work setup wakes the session by its own prompt and never by the one after a turn', async ($, on) => {
  const clock = mock.clock(on)
  const { prompts } = await start($, on, { isClockHeld: true })

  await runWork($, 'setup')
  await clock.advance(1_000)
  await loadSkill($)
  await endTurn($)
  expect(prompts.filter(text => text.includes(CONTINUE))).toEqual([])
  expect(prompts).toHaveLength(1)
})

test('a deny of write_config itself stands over an allow rule for its command, and nothing is remembered or run', async ($, on) => {
  const { rules, calls, files } = await start($, on, { commands: { [RUN]: {} } })

  await loadSkill($)
  rules.other = { decision: 'deny', reason: 'write_config is denied in settings' }

  const verdict = await check($, CHECK)

  expect(verdict).toMatchObject({ decision: 'deny', reason: 'write_config is denied in settings' })
  expect(rules.asked).toEqual([])

  rules.other = { decision: 'allow' }
  expect((await $.tool.run({ tool: WRITE, tool_use_id: 'u1', commit: CHECK })).deny).toContain('or it was not shown')
  expect(calls.some(call => call.startsWith('sh '))).toBe(false)
  expect(files.has(FILE)).toBe(false)
})

/** A session whose config file holds this line as its commit, with the flow open; the host. */
async function keptCommand($: TestEngine, on: TestOn, line: string) {
  const text = `version = 1\n[checks]\n${line}\n`
  const host = await start($, on, { files: { [FILE]: text } })

  await loadSkill($)

  return { ...host, text }
}

for (const [name, line] of [['a line break', 'commit = "a\\nb"'], ['a zero-width character', 'commit = "a\u200bb"']]) {
  test(`a command kept from the file with ${name} is refused, naming the file, and nothing runs`, async ($, on) => {
    const { calls, files, text } = await keptCommand($, on, line as string)

    expect((await $.tool.check({ tool: WRITE, input: {}, tool_use_id: 'u1' })).reason).toContain(FILE)
    expect(await write($, {})).toContain('fix it by hand')
    expect(calls.some(call => call.startsWith('sh '))).toBe(false)
    expect(files.get(FILE)).toBe(text)
  })
}

test('loading the skill again after the wake-up does not wake the session again', async ($, on) => {
  const { prompts } = await start($, on)

  await loadSkill($)
  await endTurn($)
  await loadSkill($)
  await endTurn($)
  await endTurn($)
  expect(prompts.filter(text => text.includes(CONTINUE))).toHaveLength(1)
})

test('an allow that is no rule of the person, a mode or a grant, is asked about like any command', async ($, on) => {
  const { rules } = await start($, on, {}, { decision: 'allow', reason: 'the mode allows it' })

  await loadSkill($)

  const verdict = await check($, CHECK)

  expect(verdict.decision).toBe('ask')
  expect(verdict.reason).toContain(CHECK)
  expect(rules.asked).toEqual([CHECK])
})

test('a turn the person interrupted ends the wait, so the next answer wakes nothing, and write_config stays usable', async ($, on) => {
  const { prompts, files } = await start($, on, { commands: { [RUN]: {} } })

  await loadSkill($)
  await $.turn.complete({ ...TURN, isAborted: true, reason: 'aborted' })
  await endTurn($)
  expect(prompts).toEqual([])
  expect(await write($)).toContain(`Wrote ${FILE}`)
  expect(files.has(FILE)).toBe(true)
})

test('a turn that failed changes nothing, so the answer after it wakes the session once', async ($, on) => {
  const { prompts } = await start($, on)

  await loadSkill($)
  await $.turn.complete({ ...TURN, reason: 'error' })
  expect(prompts).toEqual([])
  await endTurn($)
  expect(prompts.filter(text => text.includes(CONTINUE))).toHaveLength(1)
})

test('a wake-up the engine refuses is told to the person in a toast', async ($, on) => {
  const { toasts } = await start($, on, { isPromptRefused: true })

  await loadSkill($)
  await endTurn($)

  for (let step = 0; step < 1_000 && toasts.length === 0; step += 1) await Promise.resolve()

  expect(toasts.some(text => text.includes('The setup could not wake the session'))).toBe(true)
})

for (const [name, failure, said] of [
  ['runs out of time', 'process timed out after 120000 ms', 'timed out'],
  ['cannot start', 'spawn sh ENOENT', 'ENOENT'],
] as const) {
  test(`a check that ${name} is refused as one that could not run, and nothing is written`, async ($, on) => {
    const { files } = await start($, on, { unrunnable: { 'sh -c': failure } })

    await loadSkill($)

    const refused = await write($)

    expect(refused).toContain('The check could not run')
    expect(refused).toContain(said)
    expect(files.has(FILE)).toBe(false)
  })
}

test('a file with a table named like a member of every object is refused with its line, not with a crash', async ($, on) => {
  const { files } = await start($, on, { files: { [FILE]: 'version = 1\n[constructor]\n' } })

  await loadSkill($)

  const verdict = await $.tool.check({ tool: WRITE, input: { commit: '' }, tool_use_id: 'u1' })

  expect(verdict.decision).toBe('deny')
  expect(verdict.reason).toContain('line 2: [constructor] is not a table of the config')
  expect(await write($, { commit: '' })).toContain('line 2: [constructor] is not a table of the config')
  expect(files.get(FILE)).toBe('version = 1\n[constructor]\n')
})

test('a setup that cannot be opened by the skill is told to the person in a toast, and the skill still loads', async ($, on) => {
  on('state.set', () => ({ deny: 'the state is closed' }))

  const { toasts } = await start($, on)

  expect(await $.tool.call({ tool: 'Skill', skill: 'workflow:setup' })).not.toHaveProperty('deny')
  expect(toasts.some(text => text.includes('The setup could not be opened'))).toBe(true)
})

test('with the sandbox on the check runs inside it, with it off or unset it does not', async ($, on) => {
  const run = await start($, on, { settings: { sandbox: { enabled: true } }, commands: { [RUN]: {} } })

  await loadSkill($)
  await write($)
  expect(run.sandboxed).toEqual([RUN])
})

for (const settings of [{}, { sandbox: { enabled: false } }, { sandbox: {} }]) {
  test(`a check runs on the host when the settings say ${JSON.stringify(settings)}`, async ($, on) => {
    const { sandboxed, calls } = await start($, on, { settings, commands: { [RUN]: {} } })

    await loadSkill($)
    await write($)
    expect(calls).toContain(RUN)
    expect(sandboxed).toEqual([])
  })
}

test('settings that cannot be read run nothing and write nothing', async ($, on) => {
  const { calls, files } = await start($, on, { brokenSettings: 'settings are locked', commands: { [RUN]: {} } })

  await loadSkill($)

  const refused = await write($)

  expect(refused).toContain('The check could not run')
  expect(refused).toContain('settings are locked')
  expect(calls.some(call => call.startsWith('sh '))).toBe(false)
  expect(files.has(FILE)).toBe(false)
})

test('/work setup that cannot open the flow says so, and wakes nothing', async ($, on) => {
  const clock = mock.clock(on)

  on('state.set', () => ({ deny: 'the state is closed' }))

  const { prompts } = await start($, on, { isClockHeld: true })

  expect(await runWork($, 'setup')).toContain('The setup could not be opened')
  await clock.advance(1_000)
  expect(prompts).toEqual([])
})
