import { oneLine } from '../one-line'
import type { GateRow } from '../records'
import { fileAfter, movedTo, renamesOf, type Hunk } from './hunks'
import { isPutAside, type GateFinding } from './model'

/** How many lines from where a row's line moved to a finding may sit and still be the same problem. */
export const NEAR_LINES = 3

/** Whether a finding's text is the text a row was opened with: the row's stored finding is that text, or ends with a space and that text (after its rule and place), whatever its place is now. Empty text is never the same. */
export function hasSameText(row: Pick<GateRow, 'finding'>, finding: GateFinding): boolean {
  const text = oneLine(finding.text)

  return text !== '' && (row.finding === text || row.finding.endsWith(` ${text}`))
}

/** A row and a finding that may be the same problem, by their indexes, with whether their text is equal, how many lines apart they are and whether the finding has the status the row was opened with. */
type Pair = { row: number; finding: number; isSame: boolean; distance: number; isKind: boolean }

/** Where `matchRows` is told more of the rows: which findings a row may stand for (all when left out), and which rows pair with the first finding of their rule and file when nothing else tells them apart (none when left out). */
export type PairRules = { canStand?: (row: GateRow, finding: GateFinding) => boolean; isLoose?: (row: GateRow) => boolean }

/** Orders pairs best first: equal text, then the smaller distance, then a finding of the status the row was opened with, then row order and finding order. */
function bestFirst(a: Pair, b: Pair): number {
  return Number(b.isSame) - Number(a.isSame) || a.distance - b.distance || Number(b.isKind) - Number(a.isKind) || a.row - b.row || a.finding - b.finding
}

/**
 * Pairs each row with the finding of a new review that stands for it, as row ID to finding index, one to one. Rule and file (after a rename) must be equal. A pair needs equal text, whatever the lines, or both lines and a finding within `NEAR_LINES` of where the row's line moved to. Pairs are chosen over all rows and findings together (`bestFirst`). What is left pairs when each is the only one of its rule and file (a row `isLoose` takes the first finding, however many there are), and the row or the finding has no line; a row put aside never takes part in this, with the movement known or not, since it stands for a finding only by its text or by being near it. A row or finding without a rule pairs with nothing.
 */
export function matchRows(rows: readonly GateRow[], findings: readonly GateFinding[], hunks: ReadonlyMap<string, readonly Hunk[]> | null, rules: PairRules = {}): Map<string, number> {
  const renamed = renamesOf(hunks ?? new Map())
  const matched = new Map<string, number>()
  const taken = new Set<number>()
  const pairs: Pair[] = []
  const sameGroup = (row: GateRow, finding: GateFinding) => finding.rule === row.rule && finding.file === fileAfter(row, renamed)
  const candidates = rows.filter(row => row.rule !== null)

  for (const [row, candidate] of candidates.entries()) {
    const file = fileAfter(candidate, renamed)
    const range = hunks === null || candidate.line === null || file === null ? null : movedTo(hunks.get(file) ?? [], candidate.line)

    for (const [index, finding] of findings.entries()) {
      if (!sameGroup(candidate, finding) || rules.canStand?.(candidate, finding) === false) continue

      const isSame = hasSameText(candidate, finding)
      const distance = range === null || finding.line === null ? Number(candidate.line !== finding.line) : finding.line < range.from ? range.from - finding.line : Math.max(0, finding.line - range.to)
      const isNear = range !== null && finding.line !== null && distance <= NEAR_LINES

      if (isSame || isNear) pairs.push({ row, finding: index, isSame, distance, isKind: candidate.status === finding.status })
    }
  }

  pairs.sort(bestFirst)

  for (const pair of pairs) {
    const row = candidates[pair.row]

    if (row === undefined || matched.has(row.id) || taken.has(pair.finding)) continue

    matched.set(row.id, pair.finding)
    taken.add(pair.finding)
  }

  for (const row of candidates) {
    if (matched.has(row.id) || isPutAside(row)) continue

    const left = candidates.filter(other => !matched.has(other.id) && other.rule === row.rule && fileAfter(other, renamed) === fileAfter(row, renamed))
    const open = findings.flatMap((finding, index) => (!taken.has(index) && sameGroup(row, finding) && rules.canStand?.(row, finding) !== false ? [index] : []))
    const only = open[0]

    const isAlone = rules.isLoose?.(row) === true || (left.length === 1 && open.length === 1)

    if (isAlone && only !== undefined && (row.line === null || findings[only]?.line === null)) {
      matched.set(row.id, only)
      taken.add(only)
    }
  }

  return matched
}
