import { branchFacts, checkoutOfBranch, isForgeStatusRead, itemStage } from '../items/facts'
import { branchesIn, itemName } from '../items/model'
import { type Stage, isPullRead, redReasons } from '../items/stages'
import { plain } from '../one-line'
import { type WaitingCount, waitingCount } from '../pane-titles'
import { safeLine } from '../ship/model'
import { type BoardItem, type ForgeStatus, board, checkoutsByRepo } from '../state'
import type { PullView } from '../watch/model'
import { cellsOf, fitted } from './cells'
import { taskCount } from './tasks-plan'
import { type Elements, type Tone, FORGE_NAME, activeRuns, plural, pullParts, reviewSummary, runsIn, watchTone } from './shared'

const SEPARATOR = ' · '
const BAND_MARK = 2
const BAND_TAIL = '  /work'.length
const NAME_CELLS = 24
const PART_CELLS = 60
const RED_PARTS = 3
const MIN_CUT = 8

/** What a part of the row says: the item's name or stage, what is red, what needs the person, or a count. */
type PartKind = 'name' | 'stage' | 'red' | 'person' | 'count'

/** One part of the item's row, with the tone it is drawn in. */
type Part = { kind: PartKind; text: string; tone?: Tone }

/** What the watch could not do, in words: the pull requests it could not read, and its own problems. */
function watchProblems(): string[] {
  const watch = board.watch
  const pulls = watch?.pulls ?? []
  const only = pulls.length === 1 ? pulls[0] : undefined
  const failedReads = pulls.flatMap(pull => (pull.problem === null ? [] : [only === undefined ? `#${pull.number} ${pull.problem}` : pull.problem]))

  return [...failedReads, ...(watch?.problems ?? [])]
}

/** The watch in a few words for the band: the pull request itself when there is one, counts when there are several. */
function watchSummary(): string[] {
  const watch = board.watch
  const pulls = watch?.pulls ?? []
  const only = pulls.length === 1 ? pulls[0] : undefined
  const count = (isCounted: (pull: PullView) => boolean) => pulls.filter(isCounted).length
  const failed = count(pull => pull.ci === 'failed')
  const ended = count(pull => pull.state === 'merged' || pull.state === 'closed')
  const unhandled = pulls.reduce((sum, pull) => sum + pull.unhandled, 0)
  const pending = watch === null || watch.pending === 0 ? [] : [`${watch.pending} awaiting you`]
  const problems = watchProblems()

  if (pulls.length === 0) return problems

  if (only !== undefined) return [[`watching #${only.number}`, ...pullParts(only), ...pending].join(' '), ...problems]

  const parts = [
    `watching ${pulls.length} PRs`,
    failed > 0 ? `${failed} CI failed` : null,
    ended > 0 ? `${ended} ended` : null,
    unhandled > 0 ? `${unhandled} new` : null,
    ...pending,
  ].filter(part => part !== null)

  return [parts.join(' '), ...problems]
}

function bandTone(): Tone {
  const ci = [...board.pullRequests.values()].filter(pr => pr.state === 'open' || pr.state === 'draft').map(pr => pr.ci)
  const isForgeDown = [...board.forge.values()].some(status => status.kind === 'error')
  const reviews = reviewTones()

  if (ci.includes('failed') || isForgeDown || watchTone() === 'error' || reviews.includes('error')) return 'error'

  const isBusy = activeRuns() > 0 || ci.includes('running') || watchTone() === 'warning' || reviews.includes('warning')

  return isBusy ? 'warning' : 'success'
}

function reviewTones(): Tone[] {
  return board.checkouts.flatMap(checkout => {
    const summary = reviewSummary(checkout.records)

    return summary === null ? [] : [summary.tone]
  })
}

function reviewCounts(): string[] {
  const tones = reviewTones()
  const failing = tones.filter(tone => tone === 'error').length
  const open = tones.filter(tone => tone === 'warning').length

  return [failing > 0 ? `${failing} review failing` : null, open > 0 ? `${open} review open` : null].filter(part => part !== null)
}

/** The newest work this session registered that is not merged; null without any. */
function newestItem(): BoardItem | null {
  return board.items.filter(entry => entry.isMine && itemStage(entry) !== 'merged').at(-1) ?? null
}

/** A text from the registry or the forge as one safe, plain line of at most `cells` cells. */
function line(text: string, cells: number): string {
  return fitted(plain(safeLine(text)), cells)
}

/** The last read of the forge of each repository the item has a worktree in, or of every repository when it has none; a repository not read yet is waiting. */
function forgeOf(entry: BoardItem): ForgeStatus[] {
  const repos = new Set(branchesIn(entry.item).flatMap(branch => checkoutOfBranch(branch)?.repo ?? []))

  if (repos.size === 0) return [...board.forge.values()]

  return [...repos].map((repo): ForgeStatus => board.forge.get(repo) ?? { kind: 'waiting' })
}

/** What names the item: its first issue, else its plan's slug or its act's goal. */
function nameOf({ item }: BoardItem): string {
  const issue = item.issues[0]

  return line(issue === undefined || issue.trim() === '' ? itemName(item) : issue, NAME_CELLS)
}

function stageName(stage: Stage): string {
  return stage.charAt(0).toUpperCase() + stage.slice(1)
}

/** What is red for the item, in words: a failed CI, a conflict, a forge that cannot be read, and what the watch could not do. */
function redParts(entry: BoardItem): Part[] {
  const pulls = branchesIn(entry.item).flatMap(branch => branchFacts(entry, branch).pull ?? [])
  const failed = pulls.filter(pull => pull.ci === 'failed').map(pull => `CI failed on #${pull.number}`)
  const conflicts = pulls.filter(pull => pull.isConflicted === true).map(pull => `#${pull.number} conflicts`)
  const down = forgeOf(entry).flatMap(status => (status.kind === 'error' ? [`${FORGE_NAME[status.forge]} cannot be read`] : []))
  const all = [...new Set([...failed, ...conflicts, ...down, ...watchProblems()])]
  const shown = all.slice(0, RED_PARTS).map((text): Part => ({ kind: 'red', text: line(text, PART_CELLS), tone: 'error' }))

  return all.length > RED_PARTS ? [...shown, { kind: 'red', text: `${all.length - RED_PARTS} more red`, tone: 'error' }] : shown
}

/** What waits on the person in Needs you, as the last count of its title read it; unread until a count was made, and said so when it failed. */
function waitingPart(waiting: WaitingCount): Part[] {
  if (waiting === 'unreadable') return [{ kind: 'person', text: '◆ ? need you', tone: 'warning' }]

  return waiting === null || waiting === 0 ? [] : [{ kind: 'person', text: `◆ ${waiting} need you`, tone: 'warning' }]
}

/** The parts of the row of one item, in the order they are drawn; what the forge has not told yet is not claimed as green or ready. */
function rowOf(entry: BoardItem, waiting: WaitingCount): Part[] {
  const stage = itemStage(entry)
  const branches = branchesIn(entry.item)
  const isUnknown = forgeOf(entry).some(status => !isForgeStatusRead(status))
  const isPullStage = stage === 'ship' || stage === 'green' || stage === 'review'
  const pulls = branches.flatMap(branch => branchFacts(entry, branch).pull ?? []).filter(pull => pull.state === 'open' || pull.state === 'draft')
  const green = pulls.filter(pull => redReasons(pull).length === 0).length
  const paths = new Set(branches.flatMap(branch => checkoutOfBranch(branch)?.path ?? []))
  const agents = [...paths].flatMap(path => runsIn(path)).filter(run => run.status === 'running').length
  const tasks = taskCount(entry.progress)
  const isUnsure = (stage === 'green' || stage === 'review') && pulls.some(pull => !isPullRead(pull))
  const isReady = stage === 'review' && !isUnknown && !isUnsure
  const awaiting = typeof waiting === 'number' ? 0 : (board.watch?.pending ?? 0)
  const ready = branches.length > 1 ? 'stack ready for you' : 'ready for you'

  return [
    { kind: 'name', text: nameOf(entry) },
    { kind: 'stage', text: `${stageName(stage)}${(isPullStage && isUnknown) || isUnsure ? '?' : ''}`, ...(isUnsure ? { tone: 'warning' as const } : {}) },
    ...redParts(entry),
    ...(stage === 'build' && tasks !== null ? [{ kind: 'count' as const, text: `${tasks.done}/${tasks.total} tasks` }] : []),
    ...(agents > 0 ? [{ kind: 'count' as const, text: plural(agents, 'agent') }] : []),
    ...(isReady && green > 0 ? [{ kind: 'count' as const, text: `${green} PR${green === 1 ? '' : 's'} green` }] : []),
    ...(isReady ? [{ kind: 'person' as const, text: ready, tone: 'success' as const }] : []),
    ...waitingPart(waiting),
    ...(awaiting > 0 ? [{ kind: 'person' as const, text: `${awaiting} awaiting you`, tone: 'warning' as const }] : []),
  ]
}

function widthOf(parts: readonly Part[]): number {
  const [name, stage, ...rest] = parts

  return BAND_MARK + cellsOf(name?.text ?? '') + 1 + cellsOf(stage?.text ?? '') + rest.reduce((sum, part) => sum + SEPARATOR.length + cellsOf(part.text), 0) + BAND_TAIL
}

/** Which part drops next: the last count, and only when none is left the last part that is red or needs the person, as long as two of those are left; -1 when only the name and the stage and at most one such part are left. */
function nextToDrop(parts: readonly Part[]): number {
  const last = (kinds: readonly PartKind[]) => parts.findLastIndex(part => kinds.includes(part.kind))
  const count = last(['count'])

  return count >= 0 || parts.filter(part => part.kind === 'red' || part.kind === 'person').length < 2 ? count : last(['red', 'person'])
}

/** The parts that fit `columns` cells: parts drop from the end until the row fits; the one red or waiting part that is left is cut when at least `MIN_CUT` cells of it fit, else dropped; a name that is still too wide is cut. */
function fitRow(parts: readonly Part[], columns: number): Part[] {
  let kept = [...parts]

  while (widthOf(kept) > columns && nextToDrop(kept) >= 0) kept = kept.filter((_, at) => at !== nextToDrop(kept))

  const last = kept.at(-1)

  if (widthOf(kept) > columns && kept.length > 2 && last !== undefined) {
    const room = columns - (widthOf(kept) - cellsOf(last.text))

    kept = room >= MIN_CUT ? [...kept.slice(0, -1), { ...last, text: fitted(last.text, room) }] : kept.slice(0, -1)
  }

  const [name, ...rest] = kept

  if (name === undefined) return kept

  const room = cellsOf(name.text) - (widthOf(kept) - columns)

  return room >= cellsOf(name.text) ? kept : [{ ...name, text: fitted(name.text, Math.max(1, room)) }, ...rest]
}

/** The dot of the row: red when anything is, else warning while work goes on or waits on the person, else success. */
function rowTone(parts: readonly Part[], stage: Stage): Tone {
  if (parts.some(part => part.kind === 'red')) return 'error'

  return stage === 'review' && !parts.some(part => part.tone === 'warning') ? 'success' : 'warning'
}

function itemBand({ Box, Text }: Elements, entry: BoardItem, columns: number) {
  const all = rowOf(entry, waitingCount())
  const parts = fitRow(all, columns)
  const [name, stage, ...rest] = parts

  return (
    <Box>
      <Text color={rowTone(all, itemStage(entry))}>● </Text>
      <Text bold>{name?.text}</Text>
      <Text>{` ${stage?.text}`}</Text>
      {rest.map((part, at) => (
        <Text key={`${at}-${part.kind}`} color={part.tone}>{`${SEPARATOR}${part.text}`}</Text>
      ))}
      <Text dimColor>{'  /work'}</Text>
    </Box>
  )
}

/** The band: one row for the newest unmerged work of this session, and without any the facts of the checkouts, pull requests, agents, reviews and the watch. */
export function drawBand(elements: Elements, columns = Infinity) {
  const { Box, Text } = elements
  const entry = newestItem()

  if (entry !== null) return itemBand(elements, entry, columns)

  const open = [...board.pullRequests.values()].filter(pr => pr.state === 'open' || pr.state === 'draft').length
  const active = activeRuns()
  const repos = checkoutsByRepo().size
  const parts = [
    repos > 1 ? plural(repos, 'repo') : null,
    board.checkouts.length > 0 ? plural(board.checkouts.length, 'worktree') : null,
    open > 0 ? `${open} open PR${open === 1 ? '' : 's'}` : null,
    active > 0 ? `${active} implementing` : null,
    ...reviewCounts(),
    ...watchSummary(),
  ].filter(part => part !== null)

  return (
    <Box>
      <Text color={bandTone()}>● </Text>
      <Text>{parts.join(SEPARATOR)}</Text>
      <Text dimColor>{'  /work'}</Text>
    </Box>
  )
}

export function isBandWanted(): boolean {
  const hasReview = reviewTones().length > 0

  return board.checkouts.length > 1 || board.pullRequests.size > 0 || activeRuns() > 0 || board.watch !== null || hasReview || newestItem() !== null
}
