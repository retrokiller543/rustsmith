import type { GrantAction } from '../../types'

/** Whether a comment lands on a pull request, an issue, or a thread that may be either. */
export type Subject = 'pull' | 'issue' | 'any'

/** Where a command says its repository is: a `-R`/`--repo` flag of `gh` or `tea`, or a remote of the checkout. */
export type RepoHint =
  | { kind: 'gh'; name: string; host: string | null }
  | { kind: 'tea'; name: string }
  | { kind: 'remote'; name: string | null }

/** What a command would do, before its repository and branch are looked up. */
export type RawIntent = {
  action: GrantAction
  subject: Subject | null
  number: number | null
  repo: RepoHint
  /** The branch the command names, or null for the checkout's current one. */
  branch: string | null
  /** The directory `git -C` names. */
  cwd: string | null
  summary: string
}

/** Flags a command takes, by whether they carry a value; any other flag makes it unreadable. */
type FlagSpec = { values: readonly string[]; switches: readonly string[] }

/** Positional words and the flag values of one command. */
type Parsed = { positional: string[]; flags: Map<string, string | true> }

const NUMBER = /^[1-9]\d{0,8}$/
const GH_COMMENT: FlagSpec = { values: ['-R', '--repo', '-b', '--body', '-F', '--body-file'], switches: ['--edit-last'] }
const GH_CREATE_PR: FlagSpec = {
  values: ['-R', '--repo', '-t', '--title', '-b', '--body', '-F', '--body-file', '-B', '--base', '-H', '--head'],
  switches: ['-d', '--draft', '--fill'],
}
const GH_CREATE_ISSUE: FlagSpec = {
  values: ['-R', '--repo', '-t', '--title', '-b', '--body', '-F', '--body-file', '-l', '--label'],
  switches: [],
}
const GH_API: FlagSpec = { values: ['-X', '--method', '-f', '--raw-field', '-F', '--field', '--hostname'], switches: [] }
const TEA_COMMENT: FlagSpec = { values: ['-r', '--repo'], switches: [] }
const TEA_CREATE: FlagSpec = {
  values: ['-r', '--repo', '-t', '--title', '-d', '--description', '-b', '--base', '--head', '-L', '--labels'],
  switches: [],
}
const GIT_PUSH: FlagSpec = { values: [], switches: ['-u', '--set-upstream', '-q', '--quiet', '-v', '--verbose'] }
const GIT_COMMIT: FlagSpec = { values: ['-m', '--message', '-F', '--file'], switches: ['-a', '--all', '-q', '--quiet', '-s', '--signoff'] }
const API_COMMENT = /^\/?repos\/([^/]+)\/([^/]+)\/(pulls|issues)\/([1-9]\d*)\/comments(?:\/[1-9]\d*\/replies)?$/
const PLACEHOLDER = '{owner}/{repo}'
const TEA_PULLS = new Set(['pulls', 'pull', 'pr'])
const TEA_ISSUES = new Set(['issues', 'issue', 'i'])

function parse(args: readonly string[], spec: FlagSpec): Parsed | null {
  const parsed: Parsed = { positional: [], flags: new Map() }

  for (let index = 0; index < args.length; index += 1) {
    const word = args[index] ?? ''
    const [name, inline] = word.startsWith('--') && word.includes('=') ? word.split(/=(.*)/s) : [word, undefined]

    if (!word.startsWith('-') || word === '-') {
      parsed.positional.push(word)
      continue
    }

    if (spec.switches.includes(word)) {
      parsed.flags.set(word, true)
      continue
    }

    if (name === undefined || !spec.values.includes(name)) return null

    const value = inline ?? args[index + 1]

    if (value === undefined) return null

    parsed.flags.set(name, value)
    index += inline === undefined ? 1 : 0
  }

  return parsed
}

function flag(parsed: Parsed, ...names: string[]): string | null {
  const found = names.map(name => parsed.flags.get(name)).find(value => typeof value === 'string')

  return found ?? null
}

function ghRepo(parsed: Parsed, host: string | null = null): RepoHint {
  const name = flag(parsed, '-R', '--repo')

  return name === null ? { kind: 'remote', name: null } : { kind: 'gh', name, host }
}

function teaRepo(parsed: Parsed): RepoHint {
  const name = flag(parsed, '-r', '--repo')

  return name === null ? { kind: 'remote', name: null } : { kind: 'tea', name }
}

function intent(action: GrantAction, fields: Partial<RawIntent> & Pick<RawIntent, 'repo' | 'summary'>): RawIntent {
  return { action, subject: null, number: null, branch: null, cwd: null, ...fields }
}

function ghComment(kind: string, args: readonly string[]): RawIntent | null {
  const parsed = parse(args, GH_COMMENT)
  const target = parsed?.positional[0]

  if (parsed === null || parsed.positional.length !== 1 || target === undefined || !NUMBER.test(target)) return null

  return intent('comment', {
    subject: kind === 'pr' ? 'pull' : 'any',
    number: Number(target),
    repo: ghRepo(parsed),
    summary: `gh ${kind} comment ${target}`,
  })
}

function ghApi(args: readonly string[]): RawIntent | null {
  const parsed = parse(args, GH_API)
  const method = parsed === null ? null : flag(parsed, '-X', '--method')
  const path = parsed?.positional[0]
  const match = path === undefined ? null : API_COMMENT.exec(path)

  if (parsed === null || parsed.positional.length !== 1 || match === null) return null

  if (method !== null && method.toUpperCase() !== 'POST') return null

  const [, owner, repo, kind, number] = match
  const name = `${owner}/${repo}`
  const host = flag(parsed, '--hostname')

  return intent('comment', {
    subject: kind === 'pulls' ? 'pull' : 'any',
    number: Number(number),
    repo: name === PLACEHOLDER ? { kind: 'remote', name: null } : { kind: 'gh', name, host: host ?? 'github.com' },
    summary: `gh api ${kind} ${number} comment`,
  })
}

function ghCreate(kind: string, args: readonly string[]): RawIntent | null {
  const parsed = parse(args, kind === 'pr' ? GH_CREATE_PR : GH_CREATE_ISSUE)

  if (parsed === null || parsed.positional.length !== 0) return null

  if (kind === 'pr') {
    return intent('open-pr', { repo: ghRepo(parsed), branch: flag(parsed, '-H', '--head'), summary: 'gh pr create' })
  }

  return intent('create-issue', { repo: ghRepo(parsed), summary: 'gh issue create' })
}

function readGh(args: readonly string[]): RawIntent | null {
  const [noun, verb, ...rest] = args

  if (noun === 'api') return ghApi(args.slice(1))

  if ((noun === 'pr' || noun === 'issue') && verb === 'comment') return ghComment(noun, rest)

  if ((noun === 'pr' || noun === 'issue') && verb === 'create') return ghCreate(noun, rest)

  return null
}

function readTea(args: readonly string[]): RawIntent | null {
  const [noun, verb, ...rest] = args

  if (noun === 'comment' || noun === 'c') {
    const parsed = parse(args.slice(1), TEA_COMMENT)
    const target = parsed?.positional[0]

    if (parsed === null || target === undefined || !NUMBER.test(target) || parsed.positional.length > 2) return null

    return intent('comment', { subject: 'any', number: Number(target), repo: teaRepo(parsed), summary: `tea comment ${target}` })
  }

  const isPull = noun !== undefined && TEA_PULLS.has(noun)
  const isIssue = noun !== undefined && TEA_ISSUES.has(noun)
  const parsed = verb === 'create' && (isPull || isIssue) ? parse(rest, TEA_CREATE) : null

  if (parsed === null || parsed.positional.length !== 0) return null

  if (isPull) return intent('open-pr', { repo: teaRepo(parsed), branch: flag(parsed, '--head'), summary: 'tea pulls create' })

  return intent('create-issue', { repo: teaRepo(parsed), summary: 'tea issues create' })
}

function readPush(args: readonly string[], cwd: string | null): RawIntent | null {
  const parsed = parse(args, GIT_PUSH)
  const [remote, refspec] = parsed?.positional ?? []
  const isPlainRef = refspec === undefined || /^[\w./-]+$/.test(refspec)

  if (parsed === null || parsed.positional.length > 2 || !isPlainRef) return null

  return intent('push', {
    repo: { kind: 'remote', name: remote ?? null },
    branch: refspec === undefined || refspec === 'HEAD' ? null : refspec,
    cwd,
    summary: ['git push', remote, refspec].filter(Boolean).join(' '),
  })
}

function readCommit(args: readonly string[], cwd: string | null): RawIntent | null {
  const parsed = parse(args, GIT_COMMIT)

  if (parsed === null || parsed.positional.length !== 0 || flag(parsed, '-m', '--message', '-F', '--file') === null) {
    return null
  }

  return intent('commit', { repo: { kind: 'remote', name: null }, cwd, summary: 'git commit' })
}

function readGit(args: readonly string[]): RawIntent | null {
  const located = args[0] === '-C' ? { cwd: args[1] ?? null, rest: args.slice(2) } : { cwd: null, rest: args }

  if (args[0] === '-C' && (located.cwd === null || located.cwd.startsWith('~'))) return null

  if (located.rest[0] === 'push') return readPush(located.rest.slice(1), located.cwd)

  if (located.rest[0] === 'commit') return readCommit(located.rest.slice(1), located.cwd)

  return null
}

/** The forge write a command makes, for the commands a grant can cover; null for anything else. */
export function readIntent(argv: readonly string[]): RawIntent | null {
  const [program, ...args] = argv

  switch (program) {
    case 'gh':
      return readGh(args)
    case 'tea':
      return readTea(args)
    case 'git':
      return readGit(args)
    default:
      return null
  }
}
