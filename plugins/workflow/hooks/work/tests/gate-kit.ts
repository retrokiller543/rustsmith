import { GATE_RECORD, gateDigestsKey } from '../gate/digest'
import type { GateFinding, Ledger } from '../gate/model'
import type { GateRow, GateState } from '../records'
import { BRANCH, ROOT, type Host, type Trace } from './fixtures'
import { GATE } from './gate-flow-kit'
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

/** A ledger row that waits for the person's decision. */
export const WAITING = row({ id: 'F2', finding: 'retry path has no test', disposition: 'needs-decision' })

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

/** The digest the mod keeps of `text` as the `gate.json` the gate tool last wrote for `branch`. */
export async function gateDigest(text: string, branch = BRANCH) {
  return { key: GATE_RECORD, branch, digest: await sha256(text) }
}

/** The mod's store holding the digest of `text` as the `gate.json` the gate tool last wrote for the test branch in `repo`, so a test can seed that file as the tool's own. */
export async function keptGate(text: string, repo = ROOT): Promise<Record<string, unknown>> {
  return { [gateDigestsKey(repo)]: { version: 1, gates: [await gateDigest(text)] } }
}

/** The `gate.json` of the test worktree with these rows and what the mod's store holds of it, as the gate tool leaves both. */
export async function seededGate(rows: readonly object[], state?: GateState): Promise<Required<Pick<Host, 'files' | 'store'>>> {
  const text = gateText(rows, state)

  return { files: { [GATE]: text }, store: await keptGate(text) }
}

/** Makes `text` the `gate.json` the gate tool wrote last, in the store of a session that runs. */
export async function sealGate(trace: Trace, text: string) {
  for (const [key, value] of Object.entries(await keptGate(text))) trace.store.set(key, value)
}
