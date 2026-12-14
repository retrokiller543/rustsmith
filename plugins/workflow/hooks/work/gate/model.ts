import { oneLine } from '../one-line'
import { DISPOSITIONS, type RECORD_VERSION, type Disposition, type FindingStatus, type GateRecord, type GateRow, type GateState } from '../records'

export const GATE_ACTIONS = ['open', 'decide', 'fixing', 'verify', 'close'] as const

/** One call of the `gate` tool: open the ledger, decide a row, start fixing, verify against a new review, or close. */
export type GateAction = (typeof GATE_ACTIONS)[number]

/** One finding of a review that a gate ledger has to account for. */
export type GateFinding = {
  rule: string | null
  file: string | null
  line: number | null
  status: FindingStatus
  text: string
}

/** The part of a gate that the ledger and its rendering share. */
export type Ledger = Pick<GateRecord, 'kind' | 'issue' | 'state' | 'rows'>

/** A verification the person or the reviewer gives for one row. */
export type Verdict = { row: string; verification: string }

/** The outcome of one gate action: the new ledger, or why the action was refused. */
export type GateStep = { ok: true; ledger: Ledger } | { ok: false; reason: string }

/** The `gate.json` a gate writes, with the worktree it describes. */
export type GateFile = Ledger & {
  version: typeof RECORD_VERSION
  branch: string | null
  head: string
  fingerprint: string
  tree: string | null
  at: string
}

/** The dispositions `decide` can record: every one but `open`, which a row only starts as. */
export const DECIDABLE: readonly Disposition[] = DISPOSITIONS.filter(disposition => disposition !== 'open')

/** A list read out in a sentence: `a, b or c`. */
export function choices(values: readonly string[]): string {
  return values.length < 2 ? values.join('') : `${values.slice(0, -1).join(', ')} or ${values.at(-1)}`
}

/** Whether a row stands for the finding of a rule in a file; a row without a rule stands for none. */
export function sameFinding(row: Pick<GateRow, 'rule' | 'file'>, rule: string, file: string | null): boolean {
  return row.rule === rule && row.file === file
}

/** Where a finding is, as `file:line` with the file as `name` writes it, or null when it names no file. The answers to findings are matched on texts this is a part of, so they are lost when it changes. */
export function locationOf({ file, line }: Pick<GateFinding, 'file' | 'line'>, name = (file: string) => file): string | null {
  if (file === null) return null

  return line === null ? name(file) : `${name(file)}:${line}`
}

/** The place of a finding as it follows a rule's id: a space and its location, or nothing when it names no file. */
export function where(finding: Pick<GateFinding, 'file' | 'line'>): string {
  const location = locationOf(finding)

  return location === null ? '' : ` ${location}`
}

/** The one-line text of a finding: its rule, its location, then its text, empty parts left out and every line break made a space, so no finding adds a line wherever it is shown. */
export function findingText(finding: GateFinding): string {
  return oneLine([finding.rule, locationOf(finding), finding.text].filter(part => part !== null && part !== '').join(' '))
}

/** A new ledger row for a finding: open when the review failed it, needs a decision otherwise. */
export function newRow(id: string, finding: GateFinding): GateRow {
  const disposition: Disposition = finding.status === 'fail' ? 'open' : 'needs-decision'

  return {
    id,
    rule: finding.rule,
    file: finding.file,
    line: finding.line,
    status: finding.status,
    finding: findingText(finding),
    disposition,
    reason: '',
    verification: null,
  }
}

/** Whether a gate is still open: not yet closed as pass or blocked. */
export function isOpenGate(state: GateState): boolean {
  return state === 'ledger' || state === 'fixing' || state === 'verifying'
}

/** Why a gate that is already closed takes no more actions, or null when it is still open. */
export function closedRefusal(state: GateState): string | null {
  return isOpenGate(state) ? null : `The gate is ${state}; open a new one with action open.`
}

/** Why a row id names no row of the ledger. */
export function missingRow(rows: readonly GateRow[], id: string): string {
  if (rows.length === 0) return `No row ${id}; the ledger is empty.`

  return `No row ${id}; the rows are ${rows.map(row => row.id).join(', ')}.`
}

/** Whether a row is one the person put aside as deferred or rejected: it keeps no verification and stands for at most one finding. */
export function isPutAside(row: GateRow): boolean {
  return row.disposition === 'deferred' || row.disposition === 'rejected'
}

/** What an open row becomes once the verifying review finds it resolved: fixed on a code gate, incorporated on a plan gate. */
export function resolvedDisposition(kind: Ledger['kind']): Disposition {
  return kind === 'code' ? 'fixed' : 'incorporated'
}

/** Whether a row is settled for a pass: put aside, or fixed and found resolved by a verifying review. */
export function isSettled(row: GateRow): boolean {
  return isPutAside(row) || ((row.disposition === 'fixed' || row.disposition === 'incorporated') && row.verification === 'resolved')
}
