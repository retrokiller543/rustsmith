import { type GateReply, YOLO_ANSWER } from '../decisions'
import type { GateRow } from '../records'
import { closedRefusal, DECIDABLE, isPutAside, missingRow, type GateStep, type Ledger } from './model'

/** The disposition, row and reason the agent gives in one `decide` call. */
export type Choice = { row: string; disposition: string; reason: string }

/** The person's recorded answer to a row from the Needs you tab, `YOLO_ANSWER` when they left it to the agent, or null when there is none. */
export type AnswerOf = (row: GateRow) => GateReply | null

/** The reason a row is recorded with: the agent's own, else the person's note, else their answer when they gave one themselves. */
function reasonFor(given: string, answer: GateReply | null): string {
  const reason = given.trim()

  if (reason !== '' || answer === null || answer.answer === YOLO_ANSWER) return reason

  return answer.note === '' ? `The user's answer: ${answer.answer}` : answer.note
}

/** Records a disposition on one row of the ledger; a row that waits on the person takes one only once they answered it. */
export function decide(ledger: Ledger, choice: Choice, answerOf: AnswerOf): GateStep {
  const closed = closedRefusal(ledger.state)
  const target = ledger.rows.find(candidate => candidate.id === choice.row)
  const disposition = DECIDABLE.find(candidate => candidate === choice.disposition)
  const answer = target === undefined ? null : answerOf(target)
  const reason = reasonFor(choice.reason, answer)

  if (closed !== null) return { ok: false, reason: closed }

  if (target === undefined) return { ok: false, reason: missingRow(ledger.rows, choice.row) }

  if (disposition === undefined) {
    return {
      ok: false,
      reason: `Unknown disposition "${choice.disposition}"; use one of ${DECIDABLE.join(', ')}.`,
    }
  }

  if (disposition === 'incorporated' && ledger.kind === 'code') {
    return { ok: false, reason: 'incorporated is for plan gates; use fixed.' }
  }

  if (target.disposition === 'needs-decision' && answer === null) {
    return {
      ok: false,
      reason: `${target.id} waits on the person's answer in the /work Needs you tab; record it with decide once the answer arrives.`,
    }
  }

  if ((disposition === 'deferred' || disposition === 'rejected') && reason === '') {
    return { ok: false, reason: `${disposition} needs a reason: why the remaining risk is acceptable here.` }
  }

  return {
    ok: true,
    ledger: {
      ...ledger,
      rows: ledger.rows.map(candidate => (candidate.id === target.id ? { ...candidate, disposition, reason } : candidate)),
    },
  }
}

/** Moves a ledger with no open decisions on to fixing. */
export function startFixing(ledger: Ledger): GateStep {
  const closed = closedRefusal(ledger.state)
  const open = ledger.rows.filter(row => row.disposition === 'needs-decision').map(row => row.id)

  if (closed !== null) return { ok: false, reason: closed }

  if (open.length > 0) {
    return {
      ok: false,
      reason: `Still waiting on a decision: ${open.join(', ')}. Record each with action decide first.`,
    }
  }

  return { ok: true, ledger: { ...ledger, state: 'fixing' } }
}

/** Closes a ledger as pass or blocked, once its rows are settled; refused before verify while a row is still open, and blocked after it. A ledger without rows closes as pass. */
export function closeLedger(ledger: Ledger): GateStep {
  const closed = closedRefusal(ledger.state)
  const settled = ledger.rows.every(
    row =>
      isPutAside(row) ||
      ((row.disposition === 'fixed' || row.disposition === 'incorporated') && row.verification === 'resolved'),
  )
  const open = ledger.rows.filter(row => row.disposition === 'open').map(row => row.id)
  const isClear = ledger.rows.length === 0 && (ledger.state === 'ledger' || ledger.state === 'fixing')
  const state = (ledger.state === 'verifying' && settled) || isClear ? 'pass' : 'blocked'

  if (closed !== null) return { ok: false, reason: closed }

  if (open.length > 0 && ledger.state !== 'verifying') {
    return { ok: false, reason: `Still open: ${open.join(', ')}. Fix each and call verify, or decide it as deferred or rejected, before close.` }
  }

  return { ok: true, ledger: { ...ledger, state } }
}
