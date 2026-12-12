import { VERIFICATIONS, type GateRow, type Verification } from '../records'
import { followRows } from './follow'
import type { Hunk } from './hunks'
import { choices, closedRefusal, isPutAside, missingRow, newRow, type GateFinding, type GateStep, type Ledger, type Verdict } from './model'

/** The number of a row id such as F3, or 0 when the id is not of that form. */
function numberOf(id: string): number {
  const match = /^F(\d+)$/.exec(id)

  return match === null ? 0 : Number(match[1])
}

/** The rules of open rows that a review reports nowhere, in any status or file, sorted and each once: rows the review cannot tell resolved. */
function uncovered(rows: readonly GateRow[], findings: readonly GateFinding[], passed: readonly string[]): string[] {
  const covered = new Set([...passed, ...findings.flatMap(finding => (finding.rule === null ? [] : [finding.rule]))])
  const open = rows.filter(row => !isPutAside(row))

  return [...new Set(open.flatMap(row => (row.rule === null || covered.has(row.rule) ? [] : [row.rule])))].sort()
}

/** Checks the ledger's rows against a fresh review, given as the findings it did not pass and the rules it passed, and the verdicts given for rows without a rule. A row stands for the finding that `matchRows` pairs it with, using the hunks between the reviewed tree and the new one, so a finding that moved with its code is the same row and the same rule and file at another place is a new one; a row with no such finding is resolved unless a finding could be it (`followRows`). With hunks null, the movement is unknown and a row stays not-addressed while any finding of its rule and file fails. A resolved row that was `open` becomes fixed (incorporated on a plan gate). A row that already verified resolved is matched again, but only a `manual` finding can stand for it, and it stays resolved. Refused while the review leaves out the rule of an open row. */
export function verify(ledger: Ledger, findings: readonly GateFinding[], passed: readonly string[], verdicts: readonly Verdict[], hunks: ReadonlyMap<string, readonly Hunk[]> | null = new Map()): GateStep {
  const closed = closedRefusal(ledger.state)
  const verdictOf = new Map<string, Verification>()
  const missing = uncovered(ledger.rows, findings, passed)

  if (closed !== null) return { ok: false, reason: closed }

  if (ledger.state !== 'fixing' && ledger.state !== 'verifying') return { ok: false, reason: 'Call fixing before verify.' }

  for (const verdict of verdicts) {
    const row = ledger.rows.find(candidate => candidate.id === verdict.row)
    const verification = VERIFICATIONS.find(candidate => candidate === verdict.verification)

    if (row === undefined) return { ok: false, reason: missingRow(ledger.rows, verdict.row) }

    if (row.rule !== null) {
      return { ok: false, reason: `${verdict.row} is checked against the review; give verdicts only for rows without a rule.` }
    }

    if (verification === undefined) {
      return {
        ok: false,
        reason: `Unknown verification "${verdict.verification}"; use ${choices(VERIFICATIONS)}.`,
      }
    }

    verdictOf.set(verdict.row, verification)
  }

  if (missing.length > 0) {
    return { ok: false, reason: `The review does not cover ${missing.join(', ')}; run the reviewers that own them, then call verify again.` }
  }

  const followed = followRows(ledger, findings, hunks, verdictOf)
  const rows = [...followed.rows]
  let next = Math.max(0, ...ledger.rows.map(row => numberOf(row.id))) + 1

  for (const [index, finding] of findings.entries()) {
    if (followed.consumed.has(index)) continue

    rows.push(newRow(`F${next}`, finding))
    next += 1
  }

  return { ok: true, ledger: { ...ledger, state: 'verifying', rows } }
}
