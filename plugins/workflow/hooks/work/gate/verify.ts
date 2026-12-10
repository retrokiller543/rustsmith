import { VERIFICATIONS, type GateRow, type Verification } from '../records'
import { choices, closedRefusal, missingRow, newRow, sameFinding, type GateFinding, type GateStep, type Ledger, type Verdict } from './model'

/** The number of a row id such as F3, or 0 when the id is not of that form. */
function numberOf(id: string): number {
  const match = /^F(\d+)$/.exec(id)

  return match === null ? 0 : Number(match[1])
}

/** Whether a new review still reports a row's finding: the same rule and file failing or not checked, whatever the row's own status, since a rule that was not checked shows nothing fixed. A manual line never keeps a row open, since a `[manual]` rule is reported manual on every review. */
function isStillFound(row: GateRow, findings: readonly GateFinding[]): boolean {
  return findings.some(
    finding => finding.rule !== null && sameFinding(row, finding.rule, finding.file) && (finding.status === 'fail' || finding.status === 'not-checked'),
  )
}

/** The rules of open rows that a review reports nowhere, in any status or file, sorted and each once: rows the review cannot tell resolved. */
function uncovered(rows: readonly GateRow[], findings: readonly GateFinding[], passed: readonly string[]): string[] {
  const covered = new Set([...passed, ...findings.flatMap(finding => (finding.rule === null ? [] : [finding.rule]))])
  const open = rows.filter(row => row.disposition !== 'deferred' && row.disposition !== 'rejected')

  return [...new Set(open.flatMap(row => (row.rule === null || covered.has(row.rule) ? [] : [row.rule])))].sort()
}

/** Checks the ledger's rows against a fresh review, given as the findings it did not pass and the rules it passed, and the verdicts given for rows without a rule. Refused while the review leaves out the rule of an open row. */
export function verify(ledger: Ledger, findings: readonly GateFinding[], passed: readonly string[], verdicts: readonly Verdict[]): GateStep {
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

  const rows: GateRow[] = ledger.rows.map(row => {
    if (row.disposition === 'deferred' || row.disposition === 'rejected') return row

    if (row.rule !== null) return { ...row, verification: isStillFound(row, findings) ? 'not-addressed' : 'resolved' }

    return { ...row, verification: verdictOf.get(row.id) ?? row.verification }
  })
  let next = Math.max(0, ...ledger.rows.map(row => numberOf(row.id))) + 1

  for (const finding of findings) {
    const rule = finding.rule
    const isKnown = rule !== null && ledger.rows.some(row => sameFinding(row, rule, finding.file))

    if (isKnown) continue

    rows.push(newRow(`F${next}`, finding, ledger.kind))
    next += 1
  }

  return { ok: true, ledger: { ...ledger, state: 'verifying', rows } }
}
