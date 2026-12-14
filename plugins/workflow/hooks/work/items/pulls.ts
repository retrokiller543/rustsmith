import type { EngineInterface } from 'claude-code'

import { CliError } from '../cli'
import { pickPerBranch, reachHost, readOrigin } from '../forge'
import { readForgejo } from '../forgejo'
import { readGitHub } from '../github'
import { captureLine } from '../record-files'
import { forgejoReader } from '../watch/forgejo'
import { gitHubReader } from '../watch/github'
import type { PullReader } from '../watch/model'
import { countOpenBotThreads, isEnded } from '../watch/model'
import type { WorkBranch } from './model'
import type { PullFacts } from './stages'

/** Asks about nobody's write access: the stage needs the threads, not who may ask for what. */
const ASK_NOBODY = () => false

/** A branch's pull request as the forge holds it right now: what its stage needs, its last commit and its address, empty when only its number was known. `isNameOnly` says that nothing but its name ties it to the branch: no worktree, no number and no merge are kept of it. A local branch of that name does not count, since it may be as old as the pull request. */
export type FreshPull = { facts: PullFacts; commit: string; url: string; isNameOnly: boolean }

async function readOne(reader: PullReader, number: number, url: string): Promise<Omit<FreshPull, 'isNameOnly'>> {
  const { state, ci, isConflicted, commit } = await reader.head(number)
  const read = isEnded(state) ? null : await reader.activity(number, ASK_NOBODY)
  const openBotThreads = read === null ? null : countOpenBotThreads(read.activity)

  return { facts: { number, state, ci, openBotThreads, isConflicted }, commit, url }
}

/** The pull request of each branch, by the branch's name, read from the forge now and not from the board, which keeps old ones when a read fails. An open one counts before a merged one; a branch the list does not name is read by the number kept for it, and has none without that. Rejects with a `CliError` when the forge is unknown or any read fails, so a missing answer is never taken for a missing pull request. */
export async function readPulls($: EngineInterface, repo: string, branches: readonly WorkBranch[]): Promise<Map<string, FreshPull>> {
  const origin = await readOrigin($, repo)
  const forge = origin === null ? null : await reachHost($, origin.host)

  if (origin === null || forge === null) throw new CliError('forge', origin === null ? `${repo} has no origin remote` : `neither gh nor tea is logged in to ${origin.host}`)

  const tips = await Promise.all(branches.map(async ({ name }) => ({ name, head: await captureLine($, ['git', 'rev-parse', '--verify', '--quiet', `refs/heads/${name}`], repo) })))
  const listed = pickPerBranch(forge.kind === 'github' ? await readGitHub($, origin, branches.map(branch => branch.name)) : await readForgejo($, origin, forge.login, tips), branches.map(branch => branch.name))
  const reader = forge.kind === 'github' ? gitHubReader($, origin) : forgejoReader($, origin, forge.login)
  const read = await Promise.all(
    branches.map(async ({ name, worktree, pull, merged }) => {
      const found = listed.get(name)
      const number = found?.number ?? pull
      const isNameOnly = worktree === null && pull === null && merged === undefined

      return number === null ? [] : [[name, { ...(await readOne(reader, number, found?.url ?? '')), isNameOnly }] as const]
    }),
  )

  return new Map(read.flat())
}
