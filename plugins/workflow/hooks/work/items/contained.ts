import type { EngineInterface } from 'claude-code'

import { runChecked, runLines } from '../cli'
import type { MergedBranch } from './model'

const LONG_TIMEOUT_MS = 120_000
const COMMIT = /^[0-9a-f]{40,64}$/
const HUNK = /^@@ .*$/
const BLOBS = 'index '
const LAST_BREAK = /\n$/
/** Brings commits from origin and writes nothing else: no tag, no FETCH_HEAD, and no ref, whatever the repository's own configuration says. */
const FETCH = ['git', 'fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--no-recurse-submodules', '--refmap=', 'origin']
/** Prints the patch of each commit it reads, under a line with the commit's own name and one with the second it was authored, which a rebase keeps. */
const PATCHES = ['git', 'diff-tree', '--stdin', '-r', '-p', '--root', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none', '--format=%H%nauthored %at']

/** Brings the last commit of each merged pull request from origin, which may be one the forge made and no local branch has. */
async function fetchHeads($: EngineInterface, repo: string, merged: readonly MergedBranch[]) {
  const refs = merged.map(({ name, pull }) => {
    if (pull === null || !Number.isSafeInteger(pull) || pull < 1) throw new Error(`the number of the pull request of ${name} is not known`)

    return `refs/pull/${pull}/head`
  })

  await runChecked($, [...FETCH, ...refs], repo, LONG_TIMEOUT_MS)
}

/** When each commit was authored and what it changes, by commit, to the last space and without where in the file it does: the line numbers and blob names differ after a rebase. A commit that changes nothing has no entry. */
async function patchesOf($: EngineInterface, repo: string, commits: readonly string[]): Promise<Map<string, string>> {
  const printed = await runChecked($, PATCHES, repo, LONG_TIMEOUT_MS, commits.map(commit => `${commit}\n`).join(''))
  const patches = new Map<string, string[]>()
  let lines: string[] = []

  for (const line of printed.replace(LAST_BREAK, '').split('\n')) {
    if (COMMIT.test(line)) {
      lines = []
      patches.set(line, lines)
    } else if (!line.startsWith(BLOBS)) {
      lines.push(line.replace(HUNK, '@@'))
    }
  }

  return new Map([...patches].map(([commit, patch]) => [commit, patch.join('\n')]))
}

/**
 * The commits of `head` that a merged commit neither holds nor has a rebased copy of. Git finds the candidates, but it
 * ignores every space and the place of a change, so their patches are compared again as they are. The same line added
 * in two places still reads the same, so a copy must also be authored at the same second, and when fewer merged
 * commits than local ones are alike in all that, nobody can tell which one is missing: all of them are.
 */
async function missingFrom($: EngineInterface, repo: string, merged: string, head: string): Promise<string[]> {
  const marked = (side: 'left' | 'right') => runLines($, ['git', 'rev-list', '--cherry-mark', `--${side}-only`, `${merged}...${head}`, '--'], repo)
  const alike = (lines: readonly string[]) => lines.filter(line => line.startsWith('=')).map(line => line.slice(1))
  const own = await marked('right')
  const candidates = alike(own)

  if (candidates.length === 0) return own.map(line => line.slice(1))

  const theirs = alike(await marked('left'))
  const patches = await patchesOf($, repo, [...theirs, ...candidates])
  const countIn = (commits: readonly string[], patch: string) => commits.filter(commit => patches.get(commit) === patch).length
  const isCopied = (patch: string | undefined) => patch !== undefined && countIn(theirs, patch) >= countIn(candidates, patch)
  const same = new Set(candidates.filter(commit => isCopied(patches.get(commit))))

  return own.map(line => line.slice(1)).filter(commit => !same.has(commit))
}

/**
 * The commits of a local branch that are in none of these merged pull requests; none when removing the branch loses
 * nothing. The forge rebases the upper branches of a stack as the lower ones are merged, so the local branch holds the
 * same changes under other names. Every head counts: a squash merge makes one commit of a lower branch, whose own
 * commits are then only under the head of that branch's pull request. A merge commit is never the same as another
 * one. Rejects when origin cannot be read or git cannot compare.
 */
export async function uncontained($: EngineInterface, repo: string, head: string, merged: readonly MergedBranch[]): Promise<string[]> {
  const heads = merged.map(branch => branch.merged)

  if (heads.length === 0 || !heads.every(commit => COMMIT.test(commit))) throw new Error('the last commit of a merged pull request is not known')

  await fetchHeads($, repo, merged)

  const [first = [], ...others] = await Promise.all(heads.map(commit => missingFrom($, repo, commit, head)))

  return first.filter(commit => others.every(missing => missing.includes(commit)))
}
