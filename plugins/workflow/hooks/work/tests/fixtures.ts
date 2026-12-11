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
  /** Path prefixes whose directories cannot be listed. */
  unlistable?: string[]
  /** A message the clock fails with when read. */
  brokenClock?: string
  /** Whether the primary worktree is on a detached HEAD. */
  detachedRoot?: boolean
  /** The folders `fs.list` names inside a directory. */
  dirs?: Record<string, string[]>
  /** The folders holding a `.git`. */
  gitDirs?: string[]
  /** Path prefixes whose writes fail. */
  unwritable?: string[]
  /** Path prefixes whose renames fail. */
  unmovable?: string[]
  /** Path prefixes whose reads fail although the file exists. */
  unreadable?: string[]
  /** Path prefixes whose writes store the text and then fail, as a write cut short does. */
  torn?: string[]
  /** A file whose first write fails without storing anything. */
  flaky?: string
  /** A message the session's directory fails with when read, so a refresh fails. */
  brokenCwd?: string
  /** While `message` is set, reading the session's id fails with it, so a refresh of the board fails; a test sets it once the session started. */
  brokenSessionId?: { message: string | null }
  /** Names of tools whose registration the engine refuses, as nothing beneath the test answers it. */
  unregistrable?: string[]
  /** Values the store holds before the test, by key. */
  store?: Record<string, unknown>
  /** A message every store read fails with. */
  brokenStore?: string
  /** Another session's change to a store key: the first `times` (one) conditional writes to it miss, and the key then holds this value. */
  racedStore?: { key: string; value: unknown; times?: number }
  /** Another session's change to a file: the first conditional write to the path misses, and the file then holds this text. */
  concurrent?: { path: string; text: string; /** The write then rejects, as one that waited too long on another session's does, instead of answering a miss. */ rejects?: boolean }
}

/** What the plugin left behind on the fake host: files it wrote, toasts, prompts, notifications and the prompts subagents started with. */
export type Trace = { files: Map<string, string>; toasts: string[]; prompts: string[]; notifications: string[]; spawned: string[]; store: Map<string, unknown>; envs: Map<string, Record<string, string>>; stdin: Map<string, string> }

export const ROOT = '/work/app'
export const TREE = '/work/app/.claude/worktrees/feat+42-tz'
export const BRANCH = 'feat/42-tz'
export const HOME = '/home/me'
export const REQUEST = `${HOME}/.claude/workflow-watch/s1.json`
export const LEDGER = `${HOME}/.claude/workflow-watch/s1.events.json`

/** The git command whose reply names the repository's common directory. */
export const COMMON_DIR = 'git rev-parse --path-format=absolute --git-common-dir'

/** The reply that names the primary worktree's `.git` as the common directory. */
export const COMMON_DIR_REPLY = { [COMMON_DIR]: { stdout: `${ROOT}/.git\n` } }

/** The repository's `info/exclude`. */
export const EXCLUDE = `${ROOT}/.git/info/exclude`

/** Host commands for a checkout whose remote matches no forge: neither `gh` nor `tea` is signed in. */
export const NO_FORGE = { 'gh auth status': { exitCode: 1 }, 'tea logins list': { stdout: '[]' } }

/** Host commands a test worktree answers: no forge signed in, and the repository's common git directory. */
export const WORKTREE_COMMANDS: Host['commands'] = { ...NO_FORGE, ...COMMON_DIR_REPLY }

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
  const stored = new Map<string, unknown>(Object.entries(host.store ?? {}))
  const versions = new Map<string, number>()
  const storeVersions = new Map<string, number>()
  let racedStores = 0
  let isRaced = false
  let isFlaked = false
  const engineRepo = host.engineRepo === undefined ? ROOT : host.engineRepo
  const trace: Trace = { files: new Map(Object.entries(host.files ?? {})), toasts: [], prompts: [], notifications: [], spawned: [], store: stored, envs: new Map(), stdin: new Map() }
  const versionOf = (path: string) => (trace.files.has(path) ? (versions.get(path) ?? 1) : 0)

  on('command.register', () => ({ value: { command: 'work' } }))
  on('tool.register', (_, e, next) => ((host.unregistrable ?? []).includes(e.name) ? next(e) : { value: { tool: `mcp__workflow__${e.name}` } }))
  on('clock.now', () => {
    if (host.brokenClock !== undefined) throw new Error(host.brokenClock)

    return { value: 1_000 }
  })
  on('store.get', (_, e) => {
    if (host.brokenStore !== undefined) return { deny: host.brokenStore }

    return { value: stored.get(e.key), ...(e.isVersioned === true ? { version: storeVersions.get(e.key) ?? 0 } : {}) }
  })
  on('store.set', (_, e) => {
    const standing = storeVersions.get(e.key) ?? 0

    if (e.ifVersion !== undefined && host.racedStore?.key === e.key && racedStores < (host.racedStore.times ?? 1)) {
      racedStores += 1
      stored.set(e.key, host.racedStore.value)
      storeVersions.set(e.key, standing + 1)

      return { value: { isSet: false, version: standing + 1 } }
    }

    if (e.ifVersion !== undefined && e.ifVersion !== standing) return { value: { isSet: false, version: standing } }

    stored.set(e.key, e.value)
    storeVersions.set(e.key, standing + 1)

    return { value: e.ifVersion === undefined ? undefined : { isSet: true, version: standing + 1 } }
  })
  on('ui.notify', (_, e) => {
    trace.notifications.push(e.text)

    return { value: { isSent: true as const, channel: 'client' as const } }
  })
  on('session.cwd', () => {
    if (host.brokenCwd !== undefined) throw new Error(host.brokenCwd)

    return { value: host.cwd ?? TREE }
  })
  on('session.id', () => {
    if (typeof host.brokenSessionId?.message === 'string') return { deny: host.brokenSessionId.message }

    return { value: 's1' }
  })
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
          { path: ROOT, vcs: 'git', branch: host.detachedRoot === true ? undefined : 'main' },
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
    if ((host.unlistable ?? []).some(prefix => e.path.startsWith(prefix))) throw new Error(`list ${e.path} failed: EACCES`)

    const slugs = Object.keys(plans).filter(() => e.path === `${TREE}/docs/plans`)
    const names = [...slugs, ...(host.dirs?.[e.path] ?? [])]

    return { value: names.map(name => ({ name, kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false })) }
  })
  on('fs.exists', (_, e) => ({
    value: trace.files.has(e.path) || host.dirs?.[e.path] !== undefined || (e.path.endsWith('/.git') && (host.gitDirs ?? []).includes(e.path.slice(0, -'/.git'.length))),
  }))
  on('fs.stat', (_, e) => {
    if (!trace.files.has(e.path)) throw new Error(`stat ${e.path} failed: ENOENT`)

    return { value: { kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false, version: versionOf(e.path) } }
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
    if ((host.unwritable ?? []).some(prefix => e.path.startsWith(prefix))) throw new Error(`read-only: ${e.path}`)

    if (host.flaky === e.path && !isFlaked) {
      isFlaked = true

      throw new Error(`write ${e.path} failed: EBUSY`)
    }

    if (e.ifVersion !== undefined && host.concurrent?.path === e.path && !isRaced) {
      isRaced = true
      trace.files.set(e.path, host.concurrent.text)
      versions.set(e.path, versionOf(e.path) + 1)

      if (host.concurrent.rejects === true) throw new Error(`write ${e.path} failed: ELOCKED`)

      return { value: { isSet: false, version: versionOf(e.path) } }
    }

    if (e.ifVersion !== undefined && e.ifVersion !== versionOf(e.path)) return { value: { isSet: false, version: versionOf(e.path) } }

    versions.set(e.path, versionOf(e.path) + 1)
    trace.files.set(e.path, e.text)

    if ((host.torn ?? []).some(prefix => e.path.startsWith(prefix))) throw new Error(`write ${e.path} failed: ENOSPC`)

    return { value: e.ifVersion === undefined ? undefined : { isSet: true, version: versionOf(e.path) } }
  })
  on('fs.rename', (_, e) => {
    if ((host.unmovable ?? []).some(prefix => e.to.startsWith(prefix))) throw new Error(`rename ${e.from} failed: EXDEV`)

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

    if (written !== undefined && (host.unreadable ?? []).some(prefix => e.path.startsWith(prefix))) throw new Error(`read ${e.path} failed: EBUSY`)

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

    if (e.init?.env !== undefined) trace.envs.set(line, e.init.env)

    if (e.init?.stdin !== undefined) trace.stdin.set(line, e.init.stdin)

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

/** Runs `/work` with the arguments in a full-screen composer; the text it answers. */
export async function runWork($: TestEngine, args: string): Promise<string> {
  const run = await $.command.run({ command: 'work', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } })

  return run.text ?? ''
}

export async function openSidebar($: TestEngine) {
  await runWork($, '')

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
  await runWork($, tab)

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
