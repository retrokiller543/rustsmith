import type { LimitedAction } from './limits'
import { NO_SWITCHES, readOption, readOptions, type OptionSpec } from './limits-options'

/** A forge command-line client whose commands the limits read. */
export type ForgeTool = 'gh' | 'tea' | 'fj'

/** The sub-commands of one forge command that only read: any of them, or those named. */
type Reads = 'any' | ReadonlySet<string>

const FORGE_OPTIONS: Record<ForgeTool, OptionSpec> = {
  gh: { values: new Set(['-R', '--repo']), switches: NO_SWITCHES },
  tea: { values: new Set(['-l', '--login', '-r', '--repo', '-R', '--remote', '-o', '--output']), switches: NO_SWITCHES },
  fj: { values: new Set(['-H', '--host', '-C', '--cwd', '--style']), switches: NO_SWITCHES },
}
const PULL_REQUEST_VERBS: Record<ForgeTool, ReadonlySet<string>> = {
  gh: new Set(['pr']),
  tea: new Set(['pr', 'pulls', 'pull']),
  fj: new Set(['pr']),
}
const LISTING = new Set(['list', 'ls', 'view'])
const READS: Record<ForgeTool, ReadonlyMap<string, Reads>> = {
  gh: new Map<string, Reads>([
    ['issue', new Set(['list', 'view', 'status'])],
    ['repo', new Set(['list', 'view', 'read-file', 'read-dir'])],
    ['release', new Set(['list', 'view'])],
    ['run', new Set(['list', 'view', 'watch'])],
    ['workflow', new Set(['list', 'view'])],
    ['label', new Set(['list'])],
    ['auth', new Set(['status'])],
    ['search', 'any'],
    ['status', 'any'],
    ['browse', 'any'],
    ['version', 'any'],
    ['help', 'any'],
  ]),
  tea: new Map<string, Reads>([
    ['issue', LISTING],
    ['issues', LISTING],
    ['i', LISTING],
    ['repo', LISTING],
    ['repos', LISTING],
    ['release', LISTING],
    ['releases', LISTING],
    ['run', new Set(['list', 'view', 'watch', 'jobs', 'logs'])],
    ['workflow', LISTING],
    ['label', LISTING],
    ['labels', LISTING],
    ['milestone', LISTING],
    ['milestones', LISTING],
    ['tag', LISTING],
    ['branch', LISTING],
    ['branches', LISTING],
    ['notification', LISTING],
    ['notifications', LISTING],
    ['auth', new Set(['status'])],
    ['logins', LISTING],
    ['search', 'any'],
    ['status', 'any'],
    ['browse', 'any'],
    ['whoami', 'any'],
    ['doctor', 'any'],
    ['version', 'any'],
    ['help', 'any'],
  ]),
  fj: new Map<string, Reads>([
    ['issue', new Set(['view', 'search', 'templates', 'browse'])],
    ['repo', new Set(['view', 'readme', 'browse', 'star-status', 'watch-status'])],
    ['release', new Set(['list', 'view', 'browse'])],
    ['tag', new Set(['list', 'view'])],
    ['wiki', new Set(['contents', 'view', 'browse'])],
    ['user', new Set(['search', 'view', 'browse', 'following', 'followers', 'repos', 'orgs', 'activity'])],
    ['org', new Set(['list', 'view', 'members', 'activity'])],
    ['whoami', 'any'],
    ['version', 'any'],
    ['help', 'any'],
  ]),
}
const FORGE_INFO = new Set(['--version', '--help', '-h'])
const NUMBER = /^\d+$/
const API_OPTIONS: OptionSpec = {
  values: new Set(['-X', '--method', '-f', '-F', '--field', '--raw-field', '--input']),
  switches: NO_SWITCHES,
}
const API_BODY = new Set(['-f', '-F', '--field', '--raw-field', '--input'])
const READ_METHODS = new Set(['GET', 'HEAD'])

/**
 * The limited action of a gh, tea or fj command: `pull-request` for its pull request command, null for a
 * built-in on the read-only list (a reading `api` call among them), and `forge` for anything else, an
 * alias or an extension included.
 */
export function forgeAction(tool: ForgeTool, args: readonly string[]): LimitedAction | null {
  const at = readOptions(FORGE_OPTIONS[tool], args).verb
  const verb = args[at]
  const rest = args.slice(at + 1)

  if (verb === undefined) return 'forge'

  if (FORGE_INFO.has(verb)) return null

  if (PULL_REQUEST_VERBS[tool].has(verb)) return 'pull-request'

  if (verb === 'api') return isApiWrite(rest) ? 'forge' : null

  return isRead(READS[tool].get(verb), rest[0]) ? null : 'forge'
}

function isRead(reads: Reads | undefined, sub: string | undefined): boolean {
  if (reads === undefined) return false

  return reads === 'any' || sub === undefined || NUMBER.test(sub) || reads.has(sub)
}

function isApiWrite(args: readonly string[]): boolean {
  const options = args.map((word, at) => readOption(API_OPTIONS, word, args[at + 1])).filter(option => option !== null)
  const methods = options.filter(option => option.name === '-X' || option.name === '--method').map(option => (option.value ?? '').toUpperCase())
  const hasBody = options.some(option => API_BODY.has(option.name))
  const method = methods.at(-1) ?? (hasBody ? 'POST' : 'GET')

  return !READ_METHODS.has(method)
}
