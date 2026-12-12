import type { Disposition, GateRow } from '../records'

/** A gate row in a file with the given disposition, not verified. */
export function gateRow(id: string, file: string, disposition: Disposition): GateRow {
  return { id, rule: 'GENERAL-1', file, line: 1, status: 'fail', finding: 'x', disposition, reason: '', verification: null }
}
