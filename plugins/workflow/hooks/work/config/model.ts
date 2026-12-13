import { isTomlProblem, parseToml, type Toml, type TomlTable } from './toml'

/** The version of the file format this plugin reads and writes. */
export const CONFIG_VERSION = 1

const TABLES = new Map<string, readonly string[]>([
  ['', ['version']],
  ['checks', ['commit']],
])
const UNSAFE_CHAR = /[\p{C}\p{Default_Ignorable_Code_Point}\u2800]|(?! )\p{Z}/u
const ESCAPES: Record<string, string> = { '\\': '\\\\', '"': '\\"', '\n': '\\n', '\t': '\\t', '\r': '\\r' }

/** The project's settings, which no one can read from the repository. `commit` is the command that must pass before an implementer commits, null for none. */
export type Config = { version: typeof CONFIG_VERSION; checks: { commit: string | null } }

/** Why a text is not a config, and the line it is on. */
export type ConfigError = { line: number; problem: string }

/** The settings someone gave, each left out when not given. */
export type ConfigInput = { commit?: string | null }

/** What a project has without the file. */
export const DEFAULT_CONFIG: Config = { version: CONFIG_VERSION, checks: { commit: null } }

/** Whether the parse failed. */
export function isConfigError(parsed: Config | ConfigError): parsed is ConfigError {
  return 'problem' in parsed
}

/** The first table or key the config does not have, with its line; null when there is none. */
function unknownIn(toml: Toml): ConfigError | null {
  for (const [name, table] of toml) {
    const known = TABLES.get(name)

    if (known === undefined) return { line: table.line, problem: `[${name}] is not a table of the config` }

    for (const [key, { line }] of table.keys) {
      if (!known.includes(key)) return { line, problem: `${name === '' ? key : `${name}.${key}`} is not a setting of the config` }
    }
  }

  return null
}

/** The version of a file: an error when it is missing or not the one this plugin reads. */
function versionIn(root: TomlTable | undefined): ConfigError | null {
  const version = root?.keys.get('version')

  if (version === undefined) return { line: 1, problem: `version is missing; write version = ${CONFIG_VERSION} before any table` }

  if (version.value !== CONFIG_VERSION) return { line: version.line, problem: `version ${String(version.value)} is not one this plugin reads; it reads version ${CONFIG_VERSION}` }

  return null
}

/** The config a text holds, or the first thing wrong with it and its line. A text is read whole or refused: a file with one bad line gives no settings at all. */
export function parseConfig(text: string): Config | ConfigError {
  const toml = parseToml(text)

  if (isTomlProblem(toml)) return toml

  const wrong = versionIn(toml.get('')) ?? unknownIn(toml)
  const commit = toml.get('checks')?.keys.get('commit')

  if (wrong !== null) return wrong

  if (commit !== undefined && typeof commit.value !== 'string') return { line: commit.line, problem: 'checks.commit must be a string' }

  return { version: CONFIG_VERSION, checks: { commit: commit === undefined ? null : blankAsNone(commit.value as string) } }
}

/** A command with nothing but blanks around it cut off, or null when nothing is left: a blank command is no check. */
export function blankAsNone(command: string | null): string | null {
  return command?.trim() || null
}

/** Whether a command is one line without tabs, control, invisible or look-alike space characters, so that the text shown is what runs. */
export function isPlainLine(command: string): boolean {
  return !UNSAFE_CHAR.test(command)
}

/** The config the given settings make over what was found: a setting that was given wins, null clearing the check. */
export function withDefaults(given: ConfigInput, detected: Config): Config {
  return { version: CONFIG_VERSION, checks: { commit: given.commit === undefined ? detected.checks.commit : blankAsNone(given.commit) } }
}

/** A text as a basic string. */
function quoted(text: string): string {
  return `"${text.replace(/[\\"\n\t\r]/gu, char => ESCAPES[char] ?? char)}"`
}

/** The file for a config, with a comment on each field. */
export function renderConfig(config: Config): string {
  return [
    '# Settings of the workflow plugin for this project. Optional: without this file the plugin uses its defaults.',
    '# Written by the setup of the workflow; you can also edit it by hand.',
    '',
    '# The version of this file format.',
    `version = ${config.version}`,
    '',
    '[checks]',
    '# A command, run with sh -c in the worktree of the task, that must pass before an implementer commits. Empty: none, and the done-when of the task is the check.',
    `commit = ${quoted(config.checks.commit ?? '')}`,
    '',
  ].join('\n')
}
