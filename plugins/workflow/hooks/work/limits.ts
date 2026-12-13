import type { ResultOf } from 'claude-code'

import { forgeAction, type ForgeTool } from './limits-forge'
import { NO_SWITCHES, readOptions, type OptionSpec } from './limits-options'
import { couldName, patternWords, shellWords } from './shell'

/** The verdict a `tool.check` hook answers with. */
export type Verdict = ResultOf['tool.check']

/**
 * The Bash actions an implementer subagent may not take without the user's approval: the named git and
 * forge actions, any other git command off the read-only list (`git`), a forge command off its
 * read-only list (`forge`), and a command that cannot be taken apart and may name git or a forge CLI
 * (`unreadable`).
 */
export type LimitedAction = 'commit' | 'push' | 'stash' | 'reset' | 'checkout' | 'pull-request' | 'git' | 'forge' | 'unreadable'

/** A program whose commands the limits read. */
type Tool = 'git' | ForgeTool

/** A word read as a program: the tool and the words it gets. */
type Call = { tool: Tool; args: readonly string[] }

/** A commit command that was read whole: the folder its `git -C` names, or null when it runs where the shell starts. */
export type PlainCommit = { folder: string | null }

const TOOLS: readonly Tool[] = ['git', 'gh', 'tea', 'fj']
const MENTIONS_TOOL = /(?:^|[^\w.-])(?:git(?:-[a-z][a-z-]*)?|gh|tea|fj)(?![\w./-])/
const QUOTING = /['"\\]/g
const HIDING_QUOTE = /\$['"]/
const SHELL_SYNTAX = /[$;&|{`\n]/
const BLANK = /\s/
const SHORT_OPTIONS = /^-[^-]/
const GIT_PROGRAM = /^git-([a-z][a-z-]*)$/
const GIT_ENV = /^(?:GIT_\w*|PAGER|EDITOR|VISUAL)(?:=|$)/
const PLAIN_WORD = /(?:[\w@%+=:,./-]|'[^']*'|"[^"$`\\]*")+/.source
const PLAIN_LINE = new RegExp(`^[ \\t]*${PLAIN_WORD}(?:[ \\t]+${PLAIN_WORD})*\\s*$`)
const COMMIT_OPTIONS: OptionSpec = { values: new Set(['-m', '--message']), switches: NO_SWITCHES }
const PATHS_MARK = '--'

const GIT_OPTIONS: OptionSpec = {
  values: new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env', '--attr-source']),
  switches: new Set([
    '--no-pager',
    '-p',
    '--paginate',
    '-P',
    '--bare',
    '--literal-pathspecs',
    '--glob-pathspecs',
    '--noglob-pathspecs',
    '--icase-pathspecs',
    '--no-replace-objects',
    '--no-optional-locks',
    '--no-advice',
  ]),
}
const CONFIG_OPTIONS = new Set(['-c', '--config-env'])
const SAFE_CONFIG = /^(?:color\.[\w.-]+|advice\.[\w.-]+|core\.quotepath|safe\.directory|user\.(?:name|email))(?:=|$)/i
const READ_ONLY_VERBS = new Set([
  'status',
  'diff',
  'log',
  'show',
  'add',
  'ls-files',
  'ls-tree',
  'rev-parse',
  'rev-list',
  'blame',
  'annotate',
  'describe',
  'cat-file',
  'merge-base',
  'shortlog',
  'show-ref',
  'for-each-ref',
  'name-rev',
  'diff-tree',
  'diff-files',
  'diff-index',
  'check-ignore',
  'check-attr',
  'version',
  'help',
  '--version',
  '--help',
])
const BRANCH_LISTING = new Set(['--show-current', '--list', '-l', '-a', '--all', '-r', '--remotes', '-v', '-vv', '--verbose', '--no-color'])
const BRANCH_PATTERNS = new Set(['--list', '-l'])
const CONFIG_READS = new Set(['--get', '--get-all', '--get-regexp', '--get-urlmatch', '--list', '-l'])
const GREP_PAGER = /^-[^-]*O|^--op/
const READ_ONLY_WHEN = new Map<string, (args: readonly string[]) => boolean>([
  ['branch', isBranchListing],
  ['config', args => args.some(arg => CONFIG_READS.has(arg)) || args[0] === 'get' || args[0] === 'list'],
  ['remote', args => args.every(arg => arg === '-v' || arg === '--verbose') || args[0] === 'get-url'],
  ['worktree', args => args[0] === 'list'],
  ['grep', args => !args.some(arg => GREP_PAGER.test(arg))],
])
const GIT_ACTION = new Map<string, LimitedAction>([
  ['commit', 'commit'],
  ['merge', 'commit'],
  ['rebase', 'commit'],
  ['cherry-pick', 'commit'],
  ['revert', 'commit'],
  ['am', 'commit'],
  ['pull', 'commit'],
  ['push', 'push'],
  ['stash', 'stash'],
  ['reset', 'reset'],
  ['checkout', 'checkout'],
  ['restore', 'checkout'],
  ['switch', 'checkout'],
])
const TOOL_NAMES = [...TOOLS, ...[...GIT_ACTION.keys()].map(verb => `git-${verb}`)]

const DESCRIBED: Record<LimitedAction, string> = {
  commit: 'commit',
  push: 'push',
  stash: 'stash',
  reset: 'reset',
  checkout: 'switch branches, or check out or restore files',
  'pull-request': 'run a pull request command',
  git: 'run this git command',
  forge: 'run this forge command',
  unreadable: 'run a git or forge command the limits cannot read',
}

/** The command string of a Bash tool input, or null when the input has none. */
export function commandOf(input: unknown): string | null {
  const command = typeof input === 'object' && input !== null ? (input as { command?: unknown }).command : null

  return typeof command === 'string' ? command : null
}

/**
 * The first limited action a Bash command takes, or null when every git and forge command in it is on
 * its read-only list. Every word naming git or a forge CLI starts a command that is read (also after an
 * `=` or anywhere in a cluster of short options, and `git-<verb>` as git with that verb); a word holding
 * a blank, shell syntax or a tool name, a redirection target and a heredoc body are read as commands of
 * their own, by the same rule; and a line that cannot be taken apart is `unreadable` when it names a
 * tool (also once quotes and backslashes are dropped), quotes with `$'…'`, or holds a pattern that could
 * expand to a tool's name.
 */
export function limitedAction(command: string): LimitedAction | null {
  const parsed = shellWords(command)
  const actions =
    parsed === null
      ? []
      : [
          ...parsed.commands.map((words, at) => wordsAction(words, parsed.commands.slice(0, at).flat(), command)),
          ...parsed.targets.map(target => wordAction(target, command)),
          ...parsed.heredocs.map(limitedAction),
        ]

  if (parsed === null) return mayHideTool(command) ? 'unreadable' : null

  return actions.find(action => action !== null) ?? null
}

/**
 * A command that is one `git [-C <folder>] commit` with a message and nothing else but paths after `--`;
 * null for any other. The line must be a single command of plain and quoted words, so that nothing in
 * it is expanded, chained or redirected, and every option that is not `-m` or `--message` in full,
 * before or after `commit`, makes it another command.
 */
export function plainCommit(command: string): PlainCommit | null {
  const words = PLAIN_LINE.test(command) ? (shellWords(command)?.commands[0] ?? []) : []
  const folder = words[1] === '-C' ? (words[2] ?? null) : null
  const [verb, ...args] = words.slice(folder === null ? 1 : 3)
  const { options, verb: end } = readOptions(COMMIT_OPTIONS, args)
  const [mark, ...paths] = args.slice(end)
  const isWhole = mark === undefined || (mark === PATHS_MARK && paths.length > 0)

  return words[0] === 'git' && verb === 'commit' && options.length > 0 && isWhole ? { folder } : null
}

/** Turns an allow into an ask when an implementer runs a limited action that no forge grant covers. */
export function limitVerdict(verdict: Verdict, command: string | null): Verdict {
  const action = command === null ? null : limitedAction(command)
  const isGranted = verdict.reason?.startsWith('forge grant ') === true

  if (verdict.decision !== 'allow' || isGranted || action === null) return verdict

  return {
    decision: 'ask',
    reason: `An implementer may not ${DESCRIBED[action]} without your approval, and no forge grant covers this command.`,
  }
}

function mayHideTool(command: string): boolean {
  const patterns = patternWords(command)
  const unquoted = command.replace(QUOTING, '')

  return (
    MENTIONS_TOOL.test(command) ||
    MENTIONS_TOOL.test(unquoted) ||
    HIDING_QUOTE.test(command) ||
    patterns.some(pattern => TOOL_NAMES.some(name => couldName(pattern, name)))
  )
}

/** The first limited action of one simple command; `earlier` are the words of the commands before it on the line, `whole` the line. */
function wordsAction(words: readonly string[], earlier: readonly string[], whole: string): LimitedAction | null {
  for (const [at, word] of words.entries()) {
    const call = callOf(word, words.slice(at + 1))
    const action = call === null ? wordAction(word, whole) : callAction(call, [...earlier, ...words.slice(0, at)])

    if (action !== null) return action
  }

  return null
}

function callOf(word: string, rest: readonly string[]): Call | null {
  const attached = SHORT_OPTIONS.test(word) ? Array.from({ length: Math.max(word.length - 2, 0) }, (_, at) => word.slice(at + 2)) : []
  const programs = [word, word.slice(word.lastIndexOf('=') + 1), ...attached]
  const names = programs.map(program => program.slice(program.lastIndexOf('/') + 1))
  const tool = names.map(name => TOOLS.find(one => one === name)).find(found => found !== undefined)
  const verb = names.map(name => GIT_PROGRAM.exec(name)?.[1]).find(found => found !== undefined)

  if (tool !== undefined) return { tool, args: rest }

  return verb === undefined ? null : { tool: 'git', args: [verb, ...rest] }
}

function wordAction(word: string, whole: string): LimitedAction | null {
  const isReread = SHELL_SYNTAX.test(word) || MENTIONS_TOOL.test(word) || BLANK.test(word)

  return word === whole || !isReread ? null : limitedAction(word)
}

function callAction(call: Call, before: readonly string[]): LimitedAction | null {
  const action = call.tool === 'git' ? gitAction(call.args) : forgeAction(call.tool, call.args)
  const isGitEnvSet = call.tool === 'git' && before.some(word => GIT_ENV.test(word))

  return action ?? (isGitEnvSet ? 'git' : null)
}

function gitAction(args: readonly string[]): LimitedAction | null {
  const { options, verb } = readOptions(GIT_OPTIONS, args)
  const isUnsafe = options.some(option => CONFIG_OPTIONS.has(option.name) && !SAFE_CONFIG.test(option.value ?? ''))

  return isUnsafe ? 'git' : gitVerbAction(args[verb], args.slice(verb + 1))
}

function gitVerbAction(verb: string | undefined, args: readonly string[]): LimitedAction | null {
  if (verb === undefined) return 'git'

  if (READ_ONLY_VERBS.has(verb) || READ_ONLY_WHEN.get(verb)?.(args) === true) return null

  return GIT_ACTION.get(verb) ?? 'git'
}

function isBranchListing(args: readonly string[]): boolean {
  const hasPatterns = args.some(arg => BRANCH_PATTERNS.has(arg))

  return args.every(arg => BRANCH_LISTING.has(arg) || (hasPatterns && !arg.startsWith('-')))
}
