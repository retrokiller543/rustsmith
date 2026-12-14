import type { AgentInfo, AgentReportInput } from 'claude-code'

import type { TestEngine } from './fixtures'
import { PANE, TREE } from './fixtures'
import { whileAsked } from './pane-kit'

export async function startSession($: TestEngine, cwd = TREE) {
  await $.session.start({ cwd, surface: 'terminal', isInteractive: true })
}

/** Runs `/work` with the arguments in a full-screen composer; the text it answers. */
export async function runWork($: TestEngine, args: string): Promise<string> {
  const run = await whileAsked(() => $.command.run({ command: 'work', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } }))

  return run.text ?? ''
}

export async function openSidebar($: TestEngine) {
  await runWork($, '')

  return $.ui.mount(PANE)
}

/** Mounts the band in a terminal `columns` wide. */
export function mountBand($: TestEngine, columns = 120) {
  return $.ui.mount({
    plugin: 'workflow',
    component: 'AbovePrompt',
    surface: 'terminal',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 3, bodyColumns: columns,scroll: { offset: 0, bodyRows: 3 }, view: {} },
  })
}

/** Runs `/work <tab>` and mounts that tab, in a pane `columns` wide when given. */
export async function openTab($: TestEngine, tab: 'work' | 'review' | 'tasks', columns?: number) {
  await runWork($, tab)

  return $.ui.mount({ ...PANE, props: { ...PANE.props, ...(columns === undefined ? {} : { bodyColumns: columns }) } })
}

/** What the band drew in `columns` as one row; the band is mounted again for each look, as the engine draws it on every prompt. */
export async function bandRow($: TestEngine, columns = 120): Promise<string> {
  const band = await mountBand($, columns)
  const row = (await band.findAll({ type: 'Text' })).map(text => text.text ?? '').join('')

  await band.unmount()

  return row
}

/** A mounted tab. */
export type Mounted = Awaited<ReturnType<typeof openTab>>

/** The element keys of everything a tab drew. */
export async function keysOf(ui: Mounted): Promise<string[]> {
  return (await ui.findAll({})).flatMap(element => (element.key === undefined ? [] : [element.key]))
}

/** The buttons the pane drew, in order, without those of the tab bar. */
export async function viewButtons(ui: Mounted) {
  return (await ui.findAll({ type: 'Button' })).filter(({ key }) => key?.startsWith('tab-') !== true)
}

/** The name of each tab in the tab bar with its count, in order; none in a full view. */
export async function tabLabels(ui: Mounted): Promise<string[]> {
  return (await ui.findAll({ type: 'Button' })).flatMap(({ key, props }) => (key?.startsWith('tab-') === true ? [String(props.label)] : []))
}

/** What a pane drew, one entry per text, in order, without the tab bar and the name of the attached work above it. */
export async function texts(ui: Mounted): Promise<string[]> {
  const drawn = (await ui.findAll({ type: 'Text' })).map(text => text.text ?? '')

  return drawn.slice((await tabLabels(ui)).length + ((await titleDrawn(ui)) === undefined ? 0 : 1))
}

/** The name of the attached work a pane drew, the row under its tab bar or at the top of a full view. */
export async function titleDrawn(ui: Mounted): Promise<string | undefined> {
  return (await ui.find({ key: 'work-title' }))?.text
}

/** The label of each button a tab drew, in order, without those of the tab bar. */
export async function labels(ui: Mounted): Promise<unknown[]> {
  return (await viewButtons(ui)).map(button => button.props.label)
}

/** The label and the address of each link a tab drew, in order. */
export async function links(ui: Awaited<ReturnType<typeof openTab>>): Promise<unknown[][]> {
  return (await ui.findAll({ type: 'Link' })).map(link => [link.props.label, link.props.href])
}

/** Spawns a junior implementer in the test worktree, or in `worktree` (none: the prompt names no worktree); `prompt` is what follows the `**Worktree:**` line, and `resume` names the agent it brings back. */
export async function spawnImplementer($: TestEngine, prompt: string, description: string, worktree: string | null = TREE, resume?: string) {
  await $.agent.spawn({
    tool_use_id: 't1',
    prompt: worktree === null ? prompt : `**Worktree:** ${worktree}\n${prompt}`,
    description,
    subagentType: 'workflow:junior-implementer',
    parentModel: 'claude-opus-5-5',
    provider: { plugin: 'workflow', tier: 'user' },
    background: false,
    fork: false,
    ...(resume === undefined ? {} : { resume: { agentId: resume } }),
  })
}

/** Spawns a reviewer in the test worktree: `rules:reviewer` with a review prompt by default. */
export async function spawnReviewer($: TestEngine, subagentType = 'rules:reviewer', prompt = `**Worktree:** ${TREE}\nReview the working tree against GENERAL-2, GENERAL-13 and GENERAL-18.`) {
  await $.agent.spawn({
    tool_use_id: 't1',
    prompt,
    description: 'review rules',
    subagentType,
    parentModel: 'claude-opus-5-5',
    provider: { plugin: 'rules', tier: 'user' },
    background: false,
    fork: false,
  })
}

/** The SHA-256 of a text, as lowercase hex. */
export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))

  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

/** An implementer as `$.agent.list()` gives it, running in the test worktree, with the fields of `over` changed. */
export function listedAgent(over: Partial<AgentInfo> = {}): AgentInfo {
  return { id: 'a1', type: 'workflow:junior-implementer', description: 'T2 x', status: 'running', kind: 'local_agent', taskStatus: 'running', label: 'T2 x', startTime: 1_000, cwd: TREE, tokenCount: 0, tokenSamples: [], hasRow: true, ...over }
}

/** What becomes of the report of the implementer `a1`, with the fields of `over` changed. */
export function reportAgent($: TestEngine, over: Partial<AgentReportInput> = {}) {
  return $.agent.report({ agentId: 'a1', subagentType: 'workflow:junior-implementer', provider: { plugin: 'workflow', tier: 'user' }, status: 'completed', text: 'done', ...over })
}
