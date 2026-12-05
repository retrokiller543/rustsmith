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
  plans?: Record<string, string>
  changes?: number
  unpushed?: number
  heads?: Record<string, string>
  files?: Record<string, string>
}

/** What the plugin left behind on the fake host: files it wrote, toasts and prompts. */
export type Trace = { files: Map<string, string>; toasts: string[]; prompts: string[] }

export const ROOT = '/work/app'
export const TREE = '/work/app/.claude/worktrees/feat+42-tz'
export const BRANCH = 'feat/42-tz'
export const HOME = '/home/me'
export const REQUEST = `${HOME}/.claude/workflow-watch/s1.json`
export const LEDGER = `${HOME}/.claude/workflow-watch/s1.events.json`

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

function replyFor(commands: Host['commands'], argv: readonly string[]): Reply {
  const line = argv.join(' ')
  const key = Object.keys(commands)
    .filter(prefix => line.startsWith(prefix))
    .sort((a, b) => b.length - a.length)[0]

  return key === undefined ? { exitCode: 127 } : (commands[key] ?? { exitCode: 127 })
}

export function fakeHost(on: TestOn, host: Host, calls: string[] = []): Trace {
  const plans = host.plans ?? {}
  const trace: Trace = { files: new Map(Object.entries(host.files ?? {})), toasts: [], prompts: [] }

  on('command.register', () => ({ value: { command: 'work' } }))
  on('session.cwd', () => ({ value: TREE }))
  on('session.id', () => ({ value: 's1' }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.run', () => ({ text: '' }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('agent.spawn', () => ({ model: 'claude-haiku-5-5', agentId: 'a1' }))
  on('tool.call', () => ({ result: {} }))
  on('vcs.list', () => [
    { path: ROOT, vcs: 'git', branch: 'main' },
    { path: TREE, vcs: 'git', branch: BRANCH },
  ])
  on('vcs.status', (_, e) => ({
    changes: e.path === TREE ? Array.from({ length: host.changes ?? 0 }, (_, i) => ({ path: `f${i}`, state: 'modified' as const })) : [],
    unpublished: e.path === TREE ? (host.unpushed ?? 0) : 0,
  }))
  on('fs.list', (_, e) => {
    const slugs = Object.keys(plans).filter(slug => e.path === `${TREE}/docs/plans`)

    return { value: slugs.map(name => ({ name, kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false })) }
  })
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
    const head = line === 'git rev-parse HEAD' ? host.heads?.[e.init?.cwd ?? ''] : undefined
    const reply = head === undefined ? replyFor(host.commands, e.argv) : { stdout: `${head}\n` }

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

export async function startSession($: TestEngine) {
  await $.session.start({ cwd: TREE, surface: 'terminal', isInteractive: true })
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
