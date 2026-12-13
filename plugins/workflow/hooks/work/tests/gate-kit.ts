import { GATE_RECORD, gateDigestsKey } from '../gate/digest'
import type { GateFinding, Ledger } from '../gate/model'
import type { GateRow, GateState } from '../records'
import { BRANCH, ROOT } from './fixtures'
import { sha256 } from './session-kit'

/** A ledger row: F1, fixed, with no rule, finding, reason or verification unless given. */
export const row = (overrides: Partial<GateRow>): GateRow => ({
  id: 'F1',
  rule: null,
  file: null,
  line: null,
  status: null,
  finding: '',
  disposition: 'fixed',
  reason: '',
  verification: null,
  ...overrides,
})

/** A failed review finding with no rule, place or text unless given. */
export const finding = (overrides: Partial<GateFinding>): GateFinding => ({
  rule: null,
  file: null,
  line: null,
  status: 'fail',
  text: '',
  ...overrides,
})

/** A ledger of a code gate for #42, or of a plan gate. */
export const ledger = (state: GateState, rows: GateRow[], kind: Ledger['kind'] = 'code'): Ledger => ({ kind, issue: '#42', state, rows })

/** A `gate.json` of a code gate with these rows, each as little or as much of a row as the test needs. */
export function gateText(rows: readonly object[], state: GateState = 'ledger'): string {
  return JSON.stringify({ version: 1, kind: 'code', head: 'abc', fingerprint: 'f', at: '2026-12-10T16:55:00Z', state, rows })
}

/** The mod's store holding the digest of `text` as the `gate.json` the gate tool last wrote for the test branch, so a test can seed that file as the tool's own. */
export async function keptGate(text: string): Promise<Record<string, unknown>> {
  return { [gateDigestsKey(ROOT)]: { version: 1, gates: [{ key: GATE_RECORD, branch: BRANCH, digest: await sha256(text) }] } }
}
