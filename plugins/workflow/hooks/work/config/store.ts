import type { EngineInterface } from 'claude-code'

import { messageOf } from '../errors'
import { mainWorktreeOf } from '../items/git'
import { folded } from '../one-line'
import { writeChecked } from '../safe-write'
import { collapsePath } from '../tasks/plan-path'
import { resolved } from '../tasks/target'
import { isConfigError, isPlainLine, parseConfig, renderConfig, type Config } from './model'

const CONFIG_DIR = '.claude'
const CONFIG_FILE = '.claude/workflow.toml'
const LINK_ADVICE = 'The config counts only at its own place in the base checkout: replace the link with the file or folder itself.'

/** A config that cannot be read or written, with the reason the agent is given. */
export class ConfigRefusal extends Error {}

/** Where the config of a base checkout is. */
export function configPath(base: string): string {
  return `${base}/${CONFIG_FILE}`
}

/** Whether a path is a config file of any checkout, in any case; the base checkout's is the one the mod reads, a worktree's would be a copy of it. */
export function isConfigPath(path: string): boolean {
  return folded(collapsePath(path.trim())).endsWith(`/${CONFIG_FILE}`)
}

/** The base checkout of the repository a folder is in; refuses a bare repository, which has none, a folder git names no repository for, and a path that is not one plain line. */
export async function baseOf($: EngineInterface, folder: string): Promise<string> {
  const main = await mainWorktreeOf($, folder)

  if (main === null) throw new ConfigRefusal(`git could not name the repository of ${folder}, so there is no base checkout to keep the config in.`)

  if (main.isBare) throw new ConfigRefusal(`${main.path} is a bare repository: it has no base checkout to keep the config in.`)

  if (!isPlainLine(main.path)) throw new ConfigRefusal('The base checkout has a line break, a control, an invisible or a look-alike space character in its path, so what the person is shown could differ from what runs.')

  return main.path
}

/** Why the config of a base checkout is not at its own place: `.claude` or `workflow.toml`, where they exist, lead anywhere but to `<real base>/.claude` and `<real base>/.claude/workflow.toml`; null when they do not exist or are in place. */
async function linkRefusal($: EngineInterface, base: string): Promise<string | null> {
  const home = (await resolved($, base))?.realPath

  if (home === undefined) return `${base} could not be resolved.`

  for (const name of [CONFIG_DIR, CONFIG_FILE]) {
    const found = await resolved($, `${base}/${name}`)

    if (found !== null && found.realPath !== `${home.replace(/\/$/u, '')}/${name}`) return `${base}/${name} is reached through a link that leads to ${found.realPath ?? 'somewhere that cannot be resolved'}. ${LINK_ADVICE}`
  }

  return null
}

/** The config of the base checkout of the repository a folder is in; null when there is no file. Refuses a file that cannot be read, is reached through a link, or does not hold a config, naming its line, and never answers settings from part of one. */
export async function loadConfig($: EngineInterface, folder: string): Promise<Config | null> {
  const base = await baseOf($, folder)
  const path = configPath(base)
  const linked = await linkRefusal($, base).catch((error: unknown) => `${path} could not be checked: ${messageOf(error)}`)

  if (linked !== null) throw new ConfigRefusal(linked)

  if (!(await $.fs.exists(path))) return null

  const text = await $.fs.read(path).catch((error: unknown) => {
    throw new ConfigRefusal(`${path} could not be read: ${messageOf(error)}.`)
  })
  const parsed = parseConfig(text)

  if (isConfigError(parsed)) throw new ConfigRefusal(`${path} line ${parsed.line}: ${parsed.problem}. Fix it by hand, or delete the file, before it is changed.`)

  return parsed
}

/** Writes the config into the base checkout of the repository a folder is in and answers where. `found` is the config that was read before: the file must still hold exactly that, so an edit made meanwhile, or a file that appeared or went away, is never written over. A file that cannot be read as a config, and a path that leads through a link, are refused. */
export async function saveConfig($: EngineInterface, folder: string, config: Config, found: Config | null): Promise<string> {
  const base = await baseOf($, folder)
  const path = configPath(base)
  const now = await loadConfig($, folder)

  if (JSON.stringify(now) !== JSON.stringify(found)) throw new ConfigRefusal(`${path} changed while the check ran, so it was not written. Call write_config again.`)

  const failure = await writeChecked($, path, renderConfig(config), 'the config', () => linkRefusal($, base))

  if (failure !== null) throw new ConfigRefusal(`${path} could not be written: ${failure}`)

  return path
}
