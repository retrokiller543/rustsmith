import type { GateRow, Verification } from '../records'
import { fileAfter, movedTo, renamesOf, type Hunk } from './hunks'
import { matchRows } from './match'
import { isPutAside, resolvedDisposition, type GateFinding, type Ledger } from './model'

/** What a verifying review makes of the rows: their new state, and the findings that stand for a row already, which open no row of their own. */
export type Followed = { rows: GateRow[]; consumed: Set<number> }

/** The line movement a verify works with: the hunks between the reviewed tree and the new one, or null when it is not known. */
type Movement = ReadonlyMap<string, readonly Hunk[]> | null

/** Whether a finding says its rule still fails: failing, or not checked, which shows nothing fixed. A manual line never does, since a `[manual]` rule is reported on every review. */
function isStillFound(finding: GateFinding): boolean {
  return finding.status === 'fail' || finding.status === 'not-checked'
}

/** A row with a verification: an open row verified resolved becomes fixed, or incorporated on a plan gate. */
function settle(row: GateRow, verification: Verification | null, kind: Ledger['kind']): GateRow {
  const disposition = row.disposition === 'open' && verification === 'resolved' ? resolvedDisposition(kind) : row.disposition

  return { ...row, disposition, verification }
}

/** Whether a finding could stand for a row: a `not-checked` finding of its rule (in its file, or without one) could be any live row, paired or not; a failing one of its rule and file could be a row no finding was paired with when it has no line, or with the movement unknown whatever its line (it still opens a row of its own then, since with no line to tell them apart it cannot be said to stand for this one). */
function covers(row: GateRow, finding: GateFinding, isPaired: boolean, renamed: ReadonlyMap<string, string>, hunks: Movement): boolean {
  if (finding.rule !== row.rule || !isStillFound(finding)) return false

  if (finding.status === 'not-checked') return finding.file === null || finding.file === fileAfter(row, renamed)

  return !isPaired && finding.file === fileAfter(row, renamed) && (hunks === null || finding.line === null)
}

/** The live rows that are not put aside and that a finding could be, as their IDs; those findings are added to `consumed`, but with the movement unknown a failing finding is not, and opens a row. A row without a line and without a pair, with the movement known, stays not-addressed while any failing finding of its rule and file exists, and takes the first that is left. */
function coveredRows(rows: readonly GateRow[], matched: ReadonlyMap<string, number>, findings: readonly GateFinding[], consumed: Set<number>, renamed: ReadonlyMap<string, string>, hunks: Movement): Set<string> {
  const covered = new Set<string>()

  for (const row of rows) {
    for (const [index, finding] of findings.entries()) {
      if (!covers(row, finding, matched.has(row.id), renamed, hunks)) continue

      covered.add(row.id)

      if (finding.status === 'not-checked' || hunks !== null) consumed.add(index)
    }
  }

  for (const row of rows.filter(candidate => candidate.line === null && !matched.has(candidate.id) && !covered.has(candidate.id))) {
    const fails = (finding: GateFinding) => isStillFound(finding) && finding.rule === row.rule && finding.file === fileAfter(row, renamed)
    const index = findings.findIndex((finding, at) => !consumed.has(at) && fails(finding))

    if (index >= 0) consumed.add(index)

    if (index >= 0 || findings.some(fails)) covered.add(row.id)
  }

  return covered
}

/** Where a row stands after the review: the place of the finding it was paired with, else where its code moved to, or with the movement unknown the same file and no line, so that the next verify is cautious. */
function placeOf(row: GateRow, found: GateFinding | undefined, renamed: ReadonlyMap<string, string>, hunks: Movement): Pick<GateRow, 'file' | 'line'> {
  const file = fileAfter(row, renamed)

  if (found !== undefined) return { file: found.file, line: found.line }

  if (hunks === null || row.line === null || file === null) return { file, line: hunks === null ? null : row.line }

  return { file, line: movedTo(hunks.get(file) ?? [], row.line).from }
}

/**
 * The rows of a ledger as the new review shows them, given the hunks between the reviewed tree and the new one, or null when the movement is not known. In one sequence:
 * 1. Rows are paired with findings in one pass (`matchRows`). A `manual` finding, which a `[manual]` rule reports again on every review, can stand only for a row opened as `manual` or without a status (an old row), settled or not; a row verified resolved can stand only for such a finding and stays resolved, and a loose one of them takes a finding of its rule and file when the row or the finding has no line. A failing or not-checked finding never stands for a resolved row. A row put aside stands for at most one finding, and only by equal text or by being near it.
 * 2. A live row that is not put aside stays not-addressed when a finding could be it (`covers`), and that finding opens no row. A row put aside stands for at most the finding paired with it.
 * 3. A paired row is not-addressed when its finding fails or is not checked, else resolved; an open row found resolved becomes fixed.
 * 4. Every row with a rule carries its current file and line, so the next verify starts from them; `finding` never changes, since the person's answers are keyed on it.
 * A wrong not-addressed costs a look, a wrong resolved hides a problem.
 */
export function followRows(ledger: Ledger, findings: readonly GateFinding[], hunks: Movement, verdictOf: ReadonlyMap<string, Verification>): Followed {
  const renamed = renamesOf(hunks ?? new Map())
  const ruled = ledger.rows.filter(row => row.rule !== null)
  const live = ruled.filter(row => isPutAside(row) || row.verification !== 'resolved')
  const isSettled = (row: GateRow) => ruled.includes(row) && !live.includes(row)
  const matched = matchRows(ruled, findings, hunks, {
    canStand: (row, finding) => (finding.status === 'manual' ? row.status === 'manual' || row.status === null : !isSettled(row)),
    isLoose: isSettled,
  })
  const consumed = new Set(matched.values())
  const covered = coveredRows(live.filter(row => !isPutAside(row)), matched, findings, consumed, renamed, hunks)

  const rows = ledger.rows.map(row => {
    if (row.rule === null) return isPutAside(row) ? row : settle(row, verdictOf.get(row.id) ?? row.verification, ledger.kind)

    const at = matched.get(row.id)
    const found = at === undefined ? undefined : findings[at]
    const place = placeOf(row, found, renamed, hunks)

    if (isPutAside(row) || isSettled(row)) return { ...row, ...place }

    const isFound = covered.has(row.id) || (found !== undefined && isStillFound(found))

    return { ...settle(row, isFound ? 'not-addressed' : 'resolved', ledger.kind), ...place }
  })

  return { rows, consumed }
}
