import type { EngineInterface } from 'claude-code'

import { isOpenState } from '../items/stages'
import type { Freshness, Records, ReviewResult } from '../records'
import { countOf } from '../records'
import type { ForgeKind, ForgeStatus, Run } from '../state'
import type { PullView } from '../watch/model'
import { board } from '../state'

/** The theme colours the sidebar marks states with. */
export type Tone = 'success' | 'warning' | 'error'

/** The element table of the surface being drawn. */
export type Elements = ReturnType<EngineInterface['ui']['resolve']>

export const FORGE_NAME: Record<ForgeKind, string> = { github: 'GitHub', forgejo: 'Forgejo' }
export const RUN_TONE: Record<Run['status'], Tone> = {
  running: 'warning',
  completed: 'success',
  failed: 'error',
  stopped: 'error',
}

export function age(since: number): string {
  const minutes = Math.floor((Date.now() - since) / 60_000)

  if (minutes < 1) return 'now'

  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h`
}

/** At most `room` of a list, the ones with the lowest rank first and the others in their order, drawn in the order the list has: what is cut is what ranks last. */
export function keepFirst<T>(list: readonly T[], room: number, rank: (one: T) => number): T[] {
  const ranked = list.map((one, at) => ({ at, rank: rank(one) })).sort((a, b) => a.rank - b.rank || a.at - b.at)
  const kept = new Set(ranked.slice(0, Math.max(0, room)).map(({ at }) => at))

  return list.filter((_, at) => kept.has(at))
}

export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

export function runsIn(path: string | null): Run[] {
  return [...board.runs.values()].filter(run => run.checkout === path)
}

/** Runs that sit under no listed worktree: none named, or one the board does not list. */
export function unplacedRuns(): Run[] {
  const listed = new Set(board.checkouts.map(checkout => checkout.path))

  return [...board.runs.values()].filter(run => run.checkout === null || !listed.has(run.checkout))
}

export function activeRuns(): number {
  return [...board.runs.values()].filter(run => run.status === 'running').length
}

export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1) || path
}

/** Keys that repeat get a number, which skips any key that is taken, since the engine refuses a whole tree that repeats an element key. */
export function uniqueKeys(keys: readonly string[]): string[] {
  const taken = new Set(keys)
  const seen = new Map<string, number>()
  const used = new Set<string>()

  return keys.map(key => {
    let count = (seen.get(key) ?? 0) + 1
    let unique = count === 1 ? key : `${key}-${count}`

    while (count > 1 && (used.has(unique) || taken.has(unique))) unique = `${key}-${++count}`

    seen.set(key, count)
    used.add(unique)

    return unique
  })
}

/** A text with every run of whitespace made one space and the ends trimmed. */
export function collapsed(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** A finding in one line: its summary, or else the first sentence of its text, whitespace collapsed. */
export function briefOf(result: Pick<ReviewResult, 'text' | 'summary'>): string {
  const text = collapsed(result.text)

  return collapsed(result.summary) || (text.match(/^.*?[.?!](?=\s+[A-Z]|$)/s)?.[0] ?? text)
}

export function forgeLine(status: ForgeStatus = { kind: 'waiting' }): string {
  switch (status.kind) {
    case 'waiting':
      return 'reading pull requests…'
    case 'no-origin':
      return 'no origin remote'
    case 'unknown-host':
      return `${status.host}: no gh or tea login for this host`
    case 'error':
      return `${FORGE_NAME[status.forge]} unreachable (${status.message})`
    case 'ok':
      return `${FORGE_NAME[status.forge]} · read ${age(status.readAt)}${age(status.readAt) === 'now' ? '' : ' ago'}`
  }
}

export function pullParts(pull: PullView): string[] {
  return [
    isOpenState(pull.state) ? null : pull.state,
    pull.ci === null ? null : `CI ${pull.ci}`,
    pull.unhandled > 0 ? `${pull.unhandled} new` : null,
  ].filter(part => part !== null)
}

/** How urgent a watched pull request is, as a rank where the lowest is first: an error, then a warning, then the rest. */
export function pullRank(pull: PullView): number {
  return (['error', 'warning', 'success'] as const).indexOf(pullTone(pull))
}

export function pullTone(pull: PullView): Tone {
  if (pull.problem !== null || pull.ci === 'failed') return 'error'

  return pull.unhandled > 0 || pull.ci === 'running' ? 'warning' : 'success'
}

export function watchTone(): Tone {
  const tones = board.watch?.pulls.map(pullTone) ?? []

  if (tones.includes('error') || (board.watch?.problems.length ?? 0) > 0) return 'error'

  return tones.includes('warning') || (board.watch?.pending ?? 0) > 0 ? 'warning' : 'success'
}

/** A checkout's review and gate in a few words, with the tone that marks it; null when it has neither record. */
export function reviewSummary({ review, gate }: Records): { text: string; tone: Tone } | null {
  const results = review?.results ?? []
  const undecided = gate?.rows.filter(row => row.disposition === 'needs-decision').length ?? 0
  const reviewParts = [
    countOf(results, 'fail') > 0 ? `${countOf(results, 'fail')} fail` : null,
    countOf(results, 'manual') > 0 ? `${countOf(results, 'manual')} manual` : null,
    countOf(results, 'not-checked') > 0 ? `${countOf(results, 'not-checked')} not checked` : null,
  ].filter(part => part !== null)
  const parts = [
    review === null ? null : `review ${review.verdict}${reviewParts.length > 0 ? ` (${reviewParts.join(', ')})` : ''}${staleMark(review.freshness)}`,
    gate === null ? null : `gate ${gate.state}${undecided > 0 ? ` (${undecided} to decide)` : ''}${staleMark(gate.freshness)}`,
  ].filter(part => part !== null)
  const isStale = review?.freshness === 'stale' || gate?.freshness === 'stale'
  let tone: Tone = 'success'

  if (parts.length === 0) return null

  if (countOf(results, 'fail') > 0 || gate?.state === 'blocked') tone = 'error'
  else if (review?.verdict !== 'clear' || (gate !== null && gate.state !== 'pass') || isStale) tone = 'warning'

  return { text: parts.join(' · '), tone }
}

function staleMark(freshness: Freshness): string {
  return freshness === 'stale' ? ', stale' : ''
}

/** How long ago an ISO time was, as `age` puts it. */
export function ageOf(iso: string): string {
  const at = Date.parse(iso)

  return Number.isNaN(at) ? '' : age(at)
}

/** The heading over the work of other sessions, which is shown and not changed. */
export const OTHER_SESSIONS = 'Other sessions'
