import type { TestBody } from 'claude-code/testing'

/** The `on` a test body receives. */
export type TestOn = Parameters<TestBody>[1]

/** The engine a test body receives. */
export type TestEngine = Parameters<TestBody>[0]

/** A canned command result, keyed by the command line's leading words. */
export type Reply = { stdout?: string; exitCode?: number }

/** What the fake host answers for one test. */
export type Host = {
  commands: Record<string, Reply>
  /** Replies for commands run in one directory, ahead of `commands`. */
  commandsIn?: Record<string, Record<string, Reply>>
  plans?: Record<string, string>
  changes?: number
  unpushed?: number
  heads?: Record<string, string>
  files?: Record<string, string>
  /** The session's directory; `TREE` when left out. */
  cwd?: string
  /** The repository the engine answers `vcs.list` and `vcs.status` for; `ROOT` when left out, none when null. */
  engineRepo?: string | null
  /** The folders `fs.list` names inside a directory. */
  dirs?: Record<string, string[]>
  /** The folders holding a `.git`. */
  gitDirs?: string[]
}

/** What the plugin left behind on the fake host: files it wrote, toasts, prompts, notifications and the prompts subagents started with. */
export type Trace = { files: Map<string, string>; toasts: string[]; prompts: string[]; notifications: string[]; spawned: string[] }

export const ROOT = '/work/app'
export const TREE = '/work/app/.claude/worktrees/feat+42-tz'
export const BRANCH = 'feat/42-tz'
export const HOME = '/home/me'
export const REQUEST = `${HOME}/.claude/workflow-watch/s1.json`
export const LEDGER = `${HOME}/.claude/workflow-watch/s1.events.json`

/** Host commands for a checkout whose remote matches no forge: neither `gh` nor `tea` is signed in. */
export const NO_FORGE = { 'gh auth status': { exitCode: 1 }, 'tea logins list': { stdout: '[]' } }

export const PANE = {
  plugin: 'workflow',
  component: 'Pane',
  requestId: 'workflow-work',
  surface: 'terminal',
  props: {
    title: 'Work',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

function replyFor(commands: Host['commands'], argv: readonly string[]): Reply | undefined {
  const line = argv.join(' ')
  const key = Object.keys(commands)
    .filter(prefix => line.startsWith(prefix))
    .sort((a, b) => b.length - a.length)[0]

  return key === undefined ? undefined : commands[key]
}

function isUnder(path: string, root: string | null): boolean {
  return root !== null && (path === root || path.startsWith(`${root}/`))
}

export function fakeHost(on: TestOn, host: Host, calls: string[] = []): Trace {
  const plans = host.plans ?? {}
  const engineRepo = host.engineRepo === undefined ? ROOT : host.engineRepo
  const trace: Trace = { files: new Map(Object.entries(host.files ?? {})), toasts: [], prompts: [], notifications: [], spawned: [] }

  on('command.register', () => ({ value: { command: 'work' } }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__workflow__${e.name}` } }))
  on('clock.now', () => ({ value: 1_000 }))
  on('ui.notify', (_, e) => {
    trace.notifications.push(e.text)

    return { value: { isSent: true as const, channel: 'client' as const } }
  })
  on('session.cwd', () => ({ value: host.cwd ?? TREE }))
  on('session.id', () => ({ value: 's1' }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.run', () => ({ text: '' }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('agent.spawn', (_, e) => {
    trace.spawned.push(e.prompt)

    return { model: 'claude-haiku-5-5', agentId: 'a1' }
  })
  on('agent.report', (_, e) => ({ text: e.text }))
  on('tool.call', (_, e, next) => (e.tool.startsWith('mcp__workflow__') ? next(e) : { result: {} }))
  on('vcs.list', (_, e) =>
    isUnder(e.path, engineRepo)
      ? [
          { path: ROOT, vcs: 'git', branch: 'main' },
          { path: TREE, vcs: 'git', branch: BRANCH },
        ]
      : [],
  )
  on('vcs.status', (_, e) =>
    isUnder(e.path, engineRepo)
      ? {
          changes: e.path === TREE ? Array.from({ length: host.changes ?? 0 }, (_, i) => ({ path: `f${i}`, state: 'modified' as const })) : [],
          unpublished: e.path === TREE ? (host.unpushed ?? 0) : 0,
        }
      : { unknown: 'outside the workspace' },
  )
  on('fs.list', (_, e) => {
    const slugs = Object.keys(plans).filter(() => e.path === `${TREE}/docs/plans`)
    const names = [...slugs, ...(host.dirs?.[e.path] ?? [])]

    return { value: names.map(name => ({ name, kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false })) }
  })
  on('fs.exists', (_, e) => ({ value: e.path.endsWith('/.git') && (host.gitDirs ?? []).includes(e.path.slice(0, -'/.git'.length)) }))
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? HOME : undefined }))
  on('ui.toast', (_, e) => {
    trace.toasts.push(e.text)

    return { value: undefined }
  })
  on('prompt.submit', (_, e) => {
    trace.prompts.push(e.text)

    return { text: e.text }
  })
  on('fs.write', (_, e) => {
    trace.files.set(e.path, e.text)

    return { value: undefined }
  })
  on('fs.rename', (_, e) => {
    const moved = trace.files.get(e.from)

    if (moved === undefined) throw new Error(`no file ${e.from}`)

    trace.files.set(e.to, moved)
    trace.files.delete(e.from)

    return { value: undefined }
  })
  on('fs.remove', (_, e) => {
    trace.files.delete(e.path)

    return { value: undefined }
  })
  on('fs.read', (_, e) => {
    const written = trace.files.get(e.path)
    const slug = Object.keys(plans).find(one => e.path === `${TREE}/docs/plans/${one}/plan.md`)

    if (written !== undefined) return { value: written }

    if (slug === undefined) throw new Error(`no file ${e.path}`)

    return { value: plans[slug] ?? '' }
  })
  on('process.run', (_, e) => {
    const line = e.argv.join(' ')
    const cwd = e.init?.cwd ?? ''
    const head = line === 'git rev-parse HEAD' ? host.heads?.[cwd] : undefined
    const reply = head === undefined
      ? (replyFor(host.commandsIn?.[cwd] ?? {}, e.argv) ?? replyFor(host.commands, e.argv) ?? { exitCode: 127 })
      : { stdout: `${head}\n` }

    calls.push(line)

    return {
      value: {
        exitCode: reply.exitCode ?? 0,
        stdout: reply.stdout ?? '',
        stderr: reply.exitCode ? 'not found' : '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })

  return trace
}

export async function startSession($: TestEngine, cwd = TREE) {
  await $.session.start({ cwd, surface: 'terminal', isInteractive: true })
}

export async function openSidebar($: TestEngine) {
  await $.command.run({
    command: 'work',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 160 },
  })

  return $.ui.mount(PANE)
}

export function mountBand($: TestEngine) {
  return $.ui.mount({
    plugin: 'workflow',
    component: 'AbovePrompt',
    surface: 'terminal',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 3, bodyColumns: 120, scroll: { offset: 0, bodyRows: 3 }, view: {} },
  })
}

export async function openTab($: TestEngine, tab: 'review' | 'tasks') {
  await $.command.run({
    command: 'work',
    args: tab,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 160 },
  })

  return $.ui.mount({ ...PANE, requestId: `workflow-${tab}`, props: { ...PANE.props, title: tab } })
}

/** Spawns a junior implementer in the test worktree; `prompt` is what follows the `**Worktree:**` line. */
export async function spawnImplementer($: TestEngine, prompt: string, description: string) {
  await $.agent.spawn({
    tool_use_id: 't1',
    prompt: `**Worktree:** ${TREE}\n${prompt}`,
    description,
    subagentType: 'workflow:junior-implementer',
    parentModel: 'claude-opus-5-5',
    provider: { plugin: 'workflow', tier: 'user' },
    background: false,
    fork: false,
  })
}
