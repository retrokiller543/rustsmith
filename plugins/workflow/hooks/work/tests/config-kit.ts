import { configPath } from '../config/store'
import { ROOT, type Host, type TestEngine, type TestOn } from './fixtures'
import { begin } from './items-kit'

export const WRITE = 'mcp__workflow__write_config'
export const FILE = configPath(ROOT)
export const CHECK = 'just check'
export const RUN = `sh -c ${CHECK}`

/** What the Bash rules answer a command: allow (with `rule` when the person's own rule did it), ask (no rule) or deny. */
export type Rule = { decision: 'allow' | 'ask' | 'deny'; reason?: string; rule?: string }

/** The Bash rules of a test, which can change while it runs, the commands they were asked about, and what the engine answers any other tool. */
export type Rules = { rule: Rule; other: Rule; asked: string[] }

/** A session at the base checkout whose Bash rules answer with `rules`; what `begin` gives and the rules. */
export async function start($: TestEngine, on: TestOn, extra: Partial<Host> = {}, rule: Rule = { decision: 'allow', reason: 'a rule', rule: 'Bash(make test:*)' }) {
  const rules: Rules = { rule, other: { decision: 'allow' }, asked: [] }

  on('tool.check', (_, e) => {
    if (e.tool !== 'Bash') return rules.other

    rules.asked.push((e.input as { command: string }).command)

    return rules.rule
  })

  on('turn.complete', () => ({ text: '' }))

  return { ...(await begin($, on, extra)), rules }
}

/** The person's words that open the flow: the main conversation loads the skill. */
export async function loadSkill($: TestEngine, agentId?: string) {
  await $.tool.call({ tool: 'Skill', skill: 'workflow:setup', agentId })
}

/** Calls `write_config` as the engine does, check first; the text of its answer, a refusal's reason too. */
export async function write($: TestEngine, input: Record<string, unknown> = { commit: CHECK }, agentId?: string): Promise<string> {
  const { result, deny, text } = await $.tool.call({ tool: WRITE, tool_use_id: 'u1', agentId, ...input })

  return deny ?? (typeof result === 'string' ? result : (text ?? ''))
}
