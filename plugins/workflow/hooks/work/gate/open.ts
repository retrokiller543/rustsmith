import { isFindingStatus, type ReviewResult } from '../records'
import { newRow, type GateFinding, type Ledger } from './model'

/** The findings of a review that a gate has to account for: every result that neither passed nor does not apply, in order. */
export function findingsOf(results: readonly ReviewResult[]): GateFinding[] {
  return results.flatMap(result =>
    isFindingStatus(result.status)
      ? [{ rule: result.id, file: result.file, line: result.line, status: result.status, text: result.text }]
      : [],
  )
}

/** A new ledger for a gate: one row per finding, numbered F1, F2 and so on, each open or waiting on a decision. */
export function openLedger(kind: Ledger['kind'], issue: string | null, findings: readonly GateFinding[]): Ledger {
  return {
    kind,
    issue,
    state: 'ledger',
    rows: findings.map((finding, index) => newRow(`F${index + 1}`, finding)),
  }
}
