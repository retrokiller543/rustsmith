import { oneLine } from '../one-line'
import { DISPOSITIONS, type Disposition, type GateRow } from '../records'
import type { GateFile, Ledger } from './model'

/** The file a gate's ledger is written to in the worktree's records directory. */
export function ledgerFileName(kind: Ledger['kind']): string {
  return kind === 'code' ? 'review-findings.md' : 'plan-review-findings.md'
}

/** The counts of the rows by disposition, the non-zero ones only, joined by a middle dot; open rows come first. */
function countsLine(rows: readonly GateRow[]): string {
  const order: readonly Disposition[] = ['open', ...DISPOSITIONS.filter(disposition => disposition !== 'open')]

  return order.flatMap(disposition => {
    const count = rows.filter(row => row.disposition === disposition).length

    if (count === 0) return []

    return [`${disposition === 'needs-decision' ? 'needs decision' : disposition} ${count}`]
  }).join(' · ')
}

/** One table cell: the text on one line, then backslashes and pipes escaped, so no text ends a cell or a line. */
function cell(text: string): string {
  return oneLine(text).replace(/\\/g, '\\\\').replace(/\|/g, '\\|')
}

/** The `review-findings.md` text of a gate: its state, its table of rows and the counts. */
export function renderLedger(gate: GateFile): string {
  const state = [
    `State: **${gate.state}**`,
    gate.kind,
    gate.issue === null ? null : `issue ${cell(gate.issue)}`,
    `head ${gate.head.slice(0, 7)}`,
    gate.at,
  ]
    .filter(part => part !== null)
    .join(' · ')
  const lines = [`# Review gate: ${gate.branch ?? 'detached HEAD'}`, '', state, '']

  if (gate.rows.length === 0) {
    lines.push('No findings.')
  } else {
    lines.push('| ID | Finding | Disposition | Reason | Verification |', '|---|---|---|---|---|')
    for (const row of gate.rows) {
      const cells = [row.id, row.finding, row.disposition, row.reason, row.verification ?? '—'].map(cell)
      lines.push(`| ${cells.join(' | ')} |`)
    }

    lines.push('', countsLine(gate.rows))
  }

  return `${lines.join('\n')}\n`
}

/** The short text a gate action returns to the agent: the state, the counts, the ledger path and each row. */
export function ledgerSummary(gate: GateFile, path: string, answered: readonly { id: string; answer: string }[] = []): string {
  const waiting = gate.rows.filter(row => row.disposition === 'needs-decision' && !answered.some(one => one.id === row.id)).map(row => row.id)
  const counts = gate.rows.length === 0 ? 'no findings.' : `${countsLine(gate.rows)}.`
  const lines = [`Gate ${gate.state}: ${counts} Ledger: ${path}`]

  for (const row of gate.rows) {
    lines.push(`- ${row.id} ${row.verification ?? row.disposition} ${row.finding}`)
  }

  if (waiting.length > 0) {
    const rows = waiting.length === 1 ? 'row waits' : 'rows wait'

    lines.push(
      `${waiting.length} ${rows} on the person in Needs you (${waiting.join(', ')}); record each answer with action decide.`,
    )
  }

  for (const { id, answer } of answered) lines.push(`${id}: already answered by the person ("${oneLine(answer)}"); record it with action decide.`)

  return lines.join('\n')
}
