import type { EngineInterface } from 'claude-code'

import { messageOf } from '../errors'
import { refreshLocal } from '../local'
import { folded } from '../one-line'
import { commonDirOf } from '../record-files'
import { sha256Hex } from '../records'
import { safeLine } from '../ship/model'
import { board } from '../state'
import { checkoutOf, isCopyPath, isPlanNamed, writtenPath } from '../tasks/plan-path'
import { resolved } from '../tasks/target'
import { isAllowedEdit, textsAfter, type TextEdit } from './freeze'
import { mainWorktreeOf } from './git'
import { itemsIn, requireReadable } from './registry'
import { approvedText } from './review'

/** A Write or Edit call as the freeze judges it. */
export type FileWrite = ({ tool: 'Write'; content: string } | ({ tool: 'Edit' } & TextEdit)) & { file_path: string }

/** An approved plan one of whose copies a call would change: its name, its draft, and the text the person approved with its digest; the text is null when it is lost. */
type Frozen = { slug: string; digest: string; draft: string; approved: string | null }

/** A `tool.call` hook's answer that keeps the tool from running, with the reason the agent is given. */
export type Refusal = { deny: string }

/** A refusal as one safe line, since the path in it is the agent's. */
export function refusal(reason: string): Refusal {
  return { deny: safeLine(reason) }
}

/** Where a path leads, every link followed; for a file that is not there yet, its name in the folder it would be written to. The path as spelled where the file system cannot say. */
export async function landing($: EngineInterface, path: string): Promise<string> {
  const found = await resolved($, path).catch(() => undefined)
  const cut = path.lastIndexOf('/')

  return found !== null || cut <= 0 ? (found?.realPath ?? path) : `${await landing($, path.slice(0, cut))}${path.slice(cut)}`
}

/** The nearest folder above a path in which `name` exists, or the nearest that exists itself when `name` is empty; null when there is none. */
async function folderAbove($: EngineInterface, path: string, name: string): Promise<string | null> {
  const folder = path.slice(0, path.lastIndexOf('/'))

  if (await $.fs.exists(`${folder}${name}` || '/')) return folder || '/'

  return folder === '' ? null : folderAbove($, folder, name)
}

/** A path with the repository it is in: the main worktree, which keys the registry, and the common git directory. A bare repository is one too, with nothing in the registry, since `work` refuses there. */
type Home = { path: string; repo: string; common: string }

/** The repository of the nearest folder above `below` that exists, asked of git for a path; null outside every repository. Throws when there is one that git does not name, since its plans cannot be looked up. */
async function homeOf($: EngineInterface, path: string, below: string): Promise<Home | null> {
  const folder = (await folderAbove($, below, '')) ?? '/'
  const main = await mainWorktreeOf($, folder)
  const common = await commonDirOf($, folder)

  if (main !== null && common !== null) return { path, repo: main.path, common }

  const marked = await folderAbove($, below, '/.git')

  if (marked !== null) throw new Error(`git could not name the repository at ${marked}`)

  return null
}

/** The repositories a path may be in: that of its own folder and, for a plan or a draft, that of its checkout, since files written beside a plan can make its folder a repository of its own. */
async function homesOf($: EngineInterface, path: string): Promise<Home[]> {
  const checkout = checkoutOf(path)
  const homes = await Promise.all([path, ...(checkout === null ? [] : [`${checkout}/`])].map(below => homeOf($, path, below)))

  return homes.filter(home => home !== null)
}

/** The approved plan a file is the draft or a copy of, in its own repository or one of the board's, which the engine may spell otherwise; null for every other file, a plan no item names and one outside every repository among them. */
async function frozenAt($: EngineInterface, paths: readonly string[]): Promise<Frozen | null> {
  const homes = (await Promise.all(paths.map(path => homesOf($, path)))).flat()

  if (homes.length === 0) return null

  if (board.checkouts.length === 0) await refreshLocal($)

  for (const repo of new Set([...homes.map(home => home.repo), ...board.checkouts.map(checkout => checkout.repo)])) {
    await requireReadable($, repo)

    const common = await commonDirOf($, repo)
    const inside = homes.filter(home => common === null || home.common === common)

    for (const item of await itemsIn($, repo)) {
      if (item.kind !== 'plan' || item.approved === null) continue

      const draft = folded(await landing($, item.draft))

      if (paths.some(path => folded(path) === draft) || inside.some(({ path }) => isCopyPath(path, item.slug))) return { slug: item.slug, digest: item.approved.digest, draft: item.draft, approved: await approvedText($, repo, item) }
    }
  }

  return null
}

async function judge($: EngineInterface, call: FileWrite): Promise<Refusal | null> {
  const spelled = await writtenPath($, call.file_path)
  const paths = [...new Set([spelled, await landing($, spelled)])]
  const frozen = paths.some(isPlanNamed) ? await frozenAt($, paths) : null

  if (frozen === null) return null

  const { slug, digest, draft, approved } = frozen
  const texts = call.tool === 'Write' ? [call.content] : textsAfter(await $.fs.read(spelled), call)
  const isPlan = `${call.file_path} is the plan ${slug}, which the person approved, so it is frozen`

  if (approved === null && call.tool === 'Write' && (await sha256Hex(call.content)) === digest) return null

  if (approved === null) return refusal(`${isPlan}; the text they approved could not be found to compare with. Write exactly that text to ${draft} to bring it back.`)

  if (texts.length === 0) return refusal(`${isPlan}, and the text to replace is not in it as given; read it again.`)

  if (texts.every(text => isAllowedEdit(approved, text))) return null

  return refusal(`${isPlan}: only ticks and the text under ## Deviations may change. Write what differs from the plan under ## Deviations.`)
}

/** The refusal of a call that could not be judged: the file may be an approved plan. */
export function unjudged({ file_path }: { file_path: string }, reason: string): Refusal {
  return refusal(`${file_path} may be an approved plan, and that could not be checked: ${reason}.`)
}

/**
 * The refusal of a Write or Edit that would change an approved plan, its draft or a copy in any
 * worktree of the repository, in more than ticks and `## Deviations`, or of one that cannot be
 * judged; null when the call may go on. The text the file would have is compared with the one the
 * person approved, not with the file, so a copy that drifted can only be brought back. A plan
 * written through Bash is out of reach here.
 */
export function frozenRefusal($: EngineInterface, call: FileWrite): Promise<Refusal | null> {
  return judge($, call).catch((error: unknown) => unjudged(call, messageOf(error)))
}
