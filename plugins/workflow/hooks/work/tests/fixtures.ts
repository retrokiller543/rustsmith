import type { TestBody } from 'claude-code/testing'

import { fakeFs } from './fake-fs'
import { fakePanes, type FakePanes, whileAsked } from './pane-kit'

/** The `on` a test body receives. */
export type TestOn = Parameters<TestBody>[1]

/** The engine a test body receives. */
export type TestEngine = Parameters<TestBody>[0]

/** A canned command result, keyed by the command line's leading words. */
export type Reply = { stdout?: string; stderr?: string; exitCode?: number; /** Whether the engine dropped the output over its limit. */ isTruncated?: boolean }

/** The reply of a fake `gh pr list` as the real one gives it: only the pull requests of the branch `--head` names, and all of them without it. Any other command, or a reply that is not a list, passes as it is. */
function listedForHead(line: string, reply: Reply): Reply {
  const head = /^gh pr list .*--head (\S+)/.exec(line)?.[1]

  if (head === undefined || reply.stdout === undefined) return reply

  const listed: unknown = JSON.parse(reply.stdout)

  return Array.isArray(listed) ? { ...reply, stdout: JSON.stringify(listed.filter(pull => pull.branch === head)) } : reply
}

/** What the fake host answers for one test; `brokenPanes` is a message the open panes cannot be listed with, and `unplacedFull` the reason the engine places no pane that asks for a full seat: its open answers `isPlaced: false`, and the pane stays in the list, undrawn; `undocked` is the reason the engine places no docked tab: its open answers `isPlaced: false` for a pane that asks for no seat; `isDrawnLate` leaves a mounted pane as it was drawn when the plugin asks for a redraw, for a press that comes before it. */
export type Host = {
  commands: Record<string, Reply>
  /** Asked for every command before the canned replies, so a test can keep a git or a forge that changes as commands run; undefined leaves it to them. */
  respond?: (line: string, cwd: string) => Reply | undefined
  /** Whether the folders follow from the files in them: `fs.list` names those files and folders, and `fs.remove` refuses a folder that is not empty and a path that is not there, as the engine does. */
  isWholeFs?: boolean
  /** Commands held until a promise settles: the first whose line starts with a key waits for its promise before it answers. */
  holds?: Record<string, Promise<unknown>>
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
  /** Commands that cannot run: the engine rejects the first whose line starts with a key, with the message given. */
  unrunnable?: Record<string, string>
  /** Whether the engine has nothing that takes a submitted prompt, so that every one fails. */
  isPromptRefused?: boolean
  /** What the settings hold, as `$.settings.read` answers it; none when left out. */
  settings?: Record<string, unknown>
  /** A message the settings cannot be read with. */
  brokenSettings?: string
  /** Whether the test answers `clock.now` itself, as `mock.clock` does. */
  isClockHeld?: boolean
  /** Whether the primary worktree is on a detached HEAD. */
  detachedRoot?: boolean
  /** The folders `fs.list` names inside a directory. A `git worktree add` that succeeds adds the folder it makes. */
  dirs?: Record<string, string[]>
  /** Symbolic links: the path of each, and the real path it leads to, which `fs.stat` answers when asked to resolve. Only the path itself is led, not the paths beneath it. */
  links?: Record<string, string>
  /** Links swapped while a call runs, leading the path and the paths beneath it: to the first target until a resolving `fs.stat` of the path reports it, then to the next, and staying on the last. A target that is the path itself is no link. */
  moving?: Record<string, string[]>
  /** A link put in place as the first `fs.write` of `of` starts: from then on `link`, and the paths beneath it, lead to `to`. */
  swapOnWrite?: { of: string; link: string; to: string }
  /** Paths whose `fs.stat` answers without a real path although asked to resolve. */
  unresolved?: string[]
  /** Paths whose `fs.exists` fails with the message given. */
  existsFails?: Record<string, string>
  /** Paths whose `fs.stat` fails with the message given. */
  statFails?: Record<string, string>
  /** Paths whose link-following `fs.stat` fails with the message given once a `torn` write of them failed, while a plain stat still answers. */
  resolveFailsAfterTorn?: Record<string, string>
  /** The folders holding a `.git`. */
  gitDirs?: string[]
  /** Path prefixes whose writes fail. */
  unwritable?: string[]
  /** Path prefixes whose renames fail. */
  unmovable?: string[]
  /** Paths that cannot be removed. */
  unremovable?: string[]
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
  /** A reason every subagent spawn is refused with. */
  spawnDeny?: string
  /** Whether a spawn is answered without an agent ID, as an engine that starts a mod's agent without telling it which. */
  isSpawnWithoutId?: boolean
  /** Whether the session keeps its agents in the foreground, so `$.agent.limits()` says background agents are off. */
  isBackgroundOff?: boolean
  /** Whether a Bash call goes on to its permission check and its run, which the test then answers; without it the call is answered at once. */
  isBashRun?: boolean
  /** Sees each command with its options before its reply goes back: it may change what the host answers next, and a text it returns fails the command, as the engine does for one it stopped. */
  afterCommand?: (line: string, init: { cwd?: string; timeoutMs?: number }) => string | undefined
  /** Worktrees the engine lists besides the primary one and `TREE`, without a branch for a detached HEAD; a test may add to them. */
  moreTrees?: { path: string; branch?: string }[]
  /** Names of tools whose registration the engine refuses, as nothing beneath the test answers it. */
  unregistrable?: string[]
  /** Values the store holds before the test, by key. */
  store?: Record<string, unknown>
  brokenPanes?: string
  unplacedFull?: string
  undocked?: string
  isDrawnLate?: boolean
  /** A message every store read fails with. */
  brokenStore?: string
  /** Another session's change to a store key: the first `times` (one) conditional writes to it miss, and the key then holds this value. */
  racedStore?: { key: string; value: unknown; times?: number }
  /** Another session's change to a file: the first conditional write to the path misses, and the file then holds this text. */
  concurrent?: { path: string; text: string; /** The write then rejects, as one that waited too long on another session's does, instead of answering a miss. */ rejects?: boolean }
}

/** What the plugin left behind on the fake host: files it wrote, toasts, prompts, notifications, the prompts subagents started with, the panes as the engine holds them, every open of a pane in order with what it asked for, how often it asked for a redraw, and the commands it registered, as `registered`. */
export type Trace = { files: Map<string, string>; toasts: string[]; prompts: string[]; notifications: string[]; spawned: string[]; spawns: { subagentType: string; description: string; prompt: string }[]; store: Map<string, unknown>; envs: Map<string, Record<string, string>>; stdin: Map<string, string>; sandboxed: string[]; panes: FakePanes; opens: { id: string; title?: string; focus?: true; placement?: string; closeOnEscape?: true; rows?: number }[]; repaints: number; registered: string[] }

export const ROOT = '/work/app'
export const TREE = '/work/app/.claude/worktrees/feat+42-tz'

/** The folder of the review and gate records of the worktree `TREE`. */
export const RECORDS = `${TREE}/.tasks/feat+42-tz`
export const BRANCH = 'feat/42-tz'
export const HOME = '/home/me'
export const REQUEST = `${HOME}/.claude/workflow-watch/s1.json`
export const LEDGER = `${HOME}/.claude/workflow-watch/s1.events.json`

/** The rows joined into the lines of a text. */
export function lines(...rows: string[]): string {
  return rows.join('\n')
}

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

/** The reply for a command line: the one under the longest key the line starts with; undefined when none matches. */
export function replyFor(commands: Host['commands'], argv: readonly string[]): Reply | undefined {
  const line = argv.join(' ')
  const key = Object.keys(commands)
    .filter(prefix => line.startsWith(prefix))
    .sort((a, b) => b.length - a.length)[0]

  return key === undefined ? undefined : commands[key]
}

/** The agent type of a spawn event: the test engine hands a plugin's own `$.agent.spawn` to the hooks as the Agent tool's input, which names it `subagent_type`. */
function typeOf(e: { subagentType?: string }): string {
  return e.subagentType ?? (e as { subagent_type?: string }).subagent_type ?? ''
}

function isUnder(path: string, root: string | null): boolean {
  return root !== null && (path === root || path.startsWith(`${root}/`))
}

/** A store that keeps versions as the mod's does: a read answers its version when asked; a conditional write misses when the version moved, and `raced` makes the first `times` (one) of those to its key miss because another session wrote `value` first. */
export type VersionedStore = {
  values: Map<string, unknown>
  read: (key: string, isVersioned: boolean) => { value: unknown; version?: number }
  write: (key: string, value: unknown, ifVersion?: number) => { isSet: boolean; version: number } | undefined
}

/** A versioned store holding `initial`. */
export function versionedStore(initial: Record<string, unknown> = {}, raced?: Host['racedStore']): VersionedStore {
  const values = new Map<string, unknown>(Object.entries(initial))
  const versions = new Map<string, number>()
  let races = 0

  return {
    values,
    read: (key, isVersioned) => ({ value: values.get(key), ...(isVersioned ? { version: versions.get(key) ?? 0 } : {}) }),
    write: (key, value, ifVersion) => {
      const standing = versions.get(key) ?? 0

      if (ifVersion !== undefined && raced?.key === key && races < (raced.times ?? 1)) {
        races += 1
        values.set(key, raced.value)
        versions.set(key, standing + 1)

        return { isSet: false, version: standing + 1 }
      }

      if (ifVersion !== undefined && ifVersion !== standing) return { isSet: false, version: standing }

      values.set(key, value)
      versions.set(key, standing + 1)

      return ifVersion === undefined ? undefined : { isSet: true, version: standing + 1 }
    },
  }
}

export function fakeHost(on: TestOn, host: Host, calls: string[] = []): Trace {
  const kept = versionedStore(host.store, host.racedStore)
  const stored = kept.values
  const engineRepo = host.engineRepo === undefined ? ROOT : host.engineRepo
  const trace: Trace = { files: new Map(Object.entries(host.files ?? {})), toasts: [], prompts: [], notifications: [], spawned: [], spawns: [], store: stored, envs: new Map(), stdin: new Map(), sandboxed: [], panes: fakePanes(() => ({ full: host.unplacedFull, docked: host.undocked })), opens: [], repaints: 0, registered: [] }

  fakeFs(on, host, trace)

  on('command.register', (_, e) => (trace.registered.push(e.name), { value: { command: 'work' } }))
  on('tool.register', (_, e, next) => ((host.unregistrable ?? []).includes(e.name) ? next(e) : { value: { tool: `mcp__workflow__${e.name}` } }))
  if (host.isClockHeld !== true) {
    on('clock.now', () => {
      if (host.brokenClock !== undefined) throw new Error(host.brokenClock)

      return { value: 1_000 }
    })
  }

  on('store.get', (_, e) => {
    if (host.brokenStore !== undefined) return { deny: host.brokenStore }

    return kept.read(e.key, e.isVersioned === true)
  })
  on('store.set', (_, e) => ({ value: kept.write(e.key, e.value, e.ifVersion) }))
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
  on('ui.invalidate', (_, e, next) => {
    trace.repaints += 1

    return host.isDrawnLate === true ? { value: undefined } : next(e)
  })
  on('ui.press', { plugin: '*' }, (_, e, next) => whileAsked(() => next(e)))
  on('ui.open', (_, e) => {
    trace.opens.push({ id: e.id, title: e.title, focus: e.focus, placement: e.placement, closeOnEscape: e.closeOnEscape, ...(e.rows === undefined ? {} : { rows: e.rows }) })

    return { value: trace.panes.open(e) }
  })
  on('ui.close', (_, e) => {
    trace.panes.close(e.id)

    return { value: undefined }
  })
  on('ui.panes', () => (host.brokenPanes === undefined ? { value: trace.panes.list() } : { deny: host.brokenPanes }))
  on('ui.focus', { plugin: '*' }, () => ({}))
  on('agent.spawn', (_, e) => {
    trace.spawned.push(e.prompt)
    trace.spawns.push({ subagentType: typeOf(e), description: e.description ?? '', prompt: e.prompt })

    if (host.spawnDeny !== undefined) return { deny: host.spawnDeny }

    if (host.isSpawnWithoutId === true) return { model: 'claude-haiku-5-5' }

    return { model: 'claude-haiku-5-5', agentId: e.resume?.agentId ?? `a${trace.spawns.length}` }
  })
  on('agent.limits', () => ({ value: { concurrent: 20, depth: 3, isBackgroundEnabled: host.isBackgroundOff !== true } }))
  on('agent.report', (_, e) => ({ text: e.text }))
  on('tool.call', (_, e, next) => (e.tool.startsWith('mcp__workflow__') || (e.tool === 'Bash' && host.isBashRun === true) ? next(e) : { result: {} }))
  on('vcs.list', (_, e) =>
    isUnder(e.path, engineRepo)
      ? [
          { path: ROOT, vcs: 'git', branch: host.detachedRoot === true ? undefined : 'main' },
          { path: TREE, vcs: 'git', branch: BRANCH },
          ...(host.moreTrees ?? []).map(tree => ({ ...tree, vcs: 'git' as const })),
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
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? HOME : undefined }))
  on('ui.toast', (_, e) => {
    trace.toasts.push(e.text)

    return { value: undefined }
  })
  if (host.isPromptRefused !== true) {
    on('prompt.submit', (_, e) => {
      trace.prompts.push(e.text)

      return { text: e.text }
    })
  }

  on('settings.read', () => (host.brokenSettings === undefined ? { value: host.settings ?? {} } : { deny: host.brokenSettings }))
  on('process.run', async (_, e) => {
    const line = e.argv.join(' ')
    const cwd = e.init?.cwd ?? ''
    const head = line === 'git rev-parse HEAD' ? host.heads?.[cwd] : undefined
    const added = /^git worktree add .*-- (\S+)/.exec(line)?.[1]
    const removed = /^git .*worktree remove -- (\S+)/.exec(line)?.[1]
    const own = host.respond?.(line, cwd)
    const canned = head === undefined
      ? (replyFor(host.commandsIn?.[cwd] ?? {}, e.argv) ?? replyFor(host.commands, e.argv) ?? { exitCode: 127 })
      : { stdout: `${head}\n` }
    const reply = listedForHead(line, own ?? canned)

    calls.push(line)

    const broken = Object.entries(host.unrunnable ?? {}).find(([prefix]) => line.startsWith(prefix))

    if (broken !== undefined) return { deny: broken[1] }

    const held = Object.keys(host.holds ?? {}).find(prefix => line.startsWith(prefix))

    if (held !== undefined) await host.holds?.[held]

    const stopped = host.afterCommand?.(line, e.init ?? {})

    if (stopped !== undefined) return { deny: stopped }

    if (added !== undefined && (reply.exitCode ?? 0) === 0) host.dirs = { ...host.dirs, [added]: [] }

    if (removed !== undefined && (reply.exitCode ?? 0) === 0) {
      host.dirs = Object.fromEntries(Object.entries(host.dirs ?? {}).filter(([path]) => !isUnder(path, removed)))

      for (const path of [...trace.files.keys()].filter(file => isUnder(file, removed))) trace.files.delete(path)
    }

    if (e.init?.sandbox === true) trace.sandboxed.push(line)

    if (e.init?.env !== undefined) trace.envs.set(line, e.init.env)

    if (e.init?.stdin !== undefined) trace.stdin.set(line, e.init.stdin)

    return {
      value: {
        exitCode: reply.exitCode ?? 0,
        stdout: reply.stdout ?? '',
        stderr: reply.stderr ?? (reply.exitCode ? 'not found' : ''),
        isStdoutTruncated: reply.isTruncated === true,
        isStderrTruncated: false,
      },
    }
  })

  return trace
}
