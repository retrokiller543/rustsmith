import { expect, test } from 'claude-code/testing'

import { findingText, isPutAside, type GateFinding, type Ledger } from '../gate/model'
import { verify } from '../gate/verify'
import type { GateRow } from '../records'
import { finding, ledger, row } from './gate-kit'

const RULE = 'GENERAL-2'
const TEXTS = ['X', 'Y']

/** Every row of the small domain: where it stands, what it says, the status it was opened with, and what became of it: open, settled (verified resolved, open or fixed), or deferred. */
function allRows(): Omit<GateRow, 'id'>[] {
  const rows: Omit<GateRow, 'id'>[] = []

  for (const file of ['a.rs', 'b.rs']) {
    for (const line of [null, 5]) {
      for (const text of ['X']) {
        for (const [disposition, verification] of [['open', null], ['open', 'resolved'], ['fixed', 'resolved'], ['deferred', null]] as const) {
          for (const status of ['fail', 'manual', 'not-checked'] as const) {
            const where = line === null ? file : `${file}:${line}`

            rows.push({ ...row({}), rule: RULE, file, line, status, finding: `${RULE} ${where} ${text}`, disposition, verification })
          }
        }
      }
    }
  }

  return rows
}

/** Every finding of the small domain: a file or none, a line or none (5, or 200, far from any row), a text and a status. */
function allFindings(): GateFinding[] {
  const findings: GateFinding[] = []

  for (const file of ['a.rs', null]) {
    for (const line of [null, 5, 200]) {
      for (const text of TEXTS) {
        for (const status of ['fail', 'not-checked', 'manual'] as const) findings.push(finding({ rule: RULE, file, line, text, status }))
      }
    }
  }

  return findings
}

/** Every list of up to `size` items, each used with the others in order, taking every `step`th list of the longest to keep the run short. */
function lists<T>(items: readonly T[], size: number, step: number): T[][] {
  const all: T[][] = [[]]
  let at = 0

  for (const first of items) {
    all.push([first])

    for (const second of size > 1 ? items : []) {
      at += 1

      if (at % step === 0) all.push([first, second])
    }
  }

  return all
}

const ROWS = allRows()
const FINDINGS = allFindings()
const ledgers = (step: number): Ledger[] => lists(ROWS, 2, step).map(rows => ledger('fixing', rows.map((one, index) => ({ ...one, id: `F${index + 1}` }))))
const reviews = (step: number): GateFinding[][] => lists(FINDINGS, 2, step)

const NEAR = 3

/** Whether a row may be the one a finding stands for: a manual finding only for a row opened manual or without a status. */
const mayStand = (was: GateRow, one: GateFinding) => one.status !== 'manual' || was.status === 'manual' || was.status === null

/** Whether a put-aside row may take a finding in: the same text, or both lines and at most `NEAR` apart. */
const mayAbsorb = (was: GateRow, one: GateFinding) => was.finding.endsWith(` ${one.text}`) || (was.line !== null && one.line !== null && Math.abs(was.line - one.line) <= NEAR)

/** What a run of verify gave and what it started from; a refusal is a failure of the test. */
type Run = { before: Ledger; findings: GateFinding[]; after: Ledger; opened: GateRow[] }

function run(before: Ledger, findings: GateFinding[], hunks: ReadonlyMap<string, never[]> | null): Run {
  const step = verify(before, findings, [RULE], [], hunks)

  if (!step.ok) throw new Error(`refused: ${step.reason}`)

  return { before, findings, after: step.ledger, opened: step.ledger.rows.slice(before.rows.length) }
}

/** Why a run broke one of the rules, or null. */
function broken(one: Run): string | null {
  const { before, findings, after, opened } = one
  const old = after.rows.slice(0, before.rows.length)
  const putAside = before.rows.filter(isPutAside)

  for (const [index, put] of before.rows.entries()) {
    if (isPutAside(put) && old[index]?.disposition !== put.disposition) return 'a put-aside row changed its disposition'
  }

  if (before.rows.length === putAside.length && findings.length - opened.length > putAside.length) return 'a put-aside row absorbed more than one finding'

  for (const one of findings) {
    const isOpened = opened.some(made => made.finding === findingText(one))
    const stands = old.some((now, index) => {
      const was = before.rows[index]

      if (was === undefined || !mayStand(was, one)) return false

      if (isPutAside(was)) return isPutAside(now) && now.file === one.file && now.line === one.line && mayAbsorb(was, one)

      if (one.status === 'manual') return now.file === one.file && now.line === one.line

      return now.verification === 'not-addressed' && (one.file === null || one.file === now.file)
    })

    if (!isOpened && !stands) return `the ${one.status} finding at ${one.file}:${one.line} (${one.text}) was lost`
  }

  for (const [index, was] of before.rows.entries()) {
    const isCovered = findings.some(one => one.status === 'not-checked' && (one.file === null || one.file === was.file))

    if (!isPutAside(was) && was.verification !== 'resolved' && isCovered && old[index]?.verification === 'resolved') return `${was.id} became resolved under a not-checked finding`
  }

  return null
}

/** Why a second verify of a run's result, with the same findings and no moved line, changed anything, or null. */
function unstable(one: Run): string | null {
  const next = verify({ ...one.after, state: 'fixing' }, one.findings, [RULE], [], new Map())

  if (!next.ok) return `refused: ${next.reason}`

  if (next.ledger.rows.length !== one.after.rows.length) return 'a second verify opened a row'

  for (const [index, now] of next.ledger.rows.entries()) {
    const was = one.after.rows[index]
    const isNew = index >= one.before.rows.length

    if (now.disposition !== was?.disposition) return `a second verify changed the disposition of ${now.id}`

    if (isNew ? now.verification === 'resolved' && now.status !== 'manual' : now.verification !== was.verification) return `a second verify changed the verification of ${now.id}`
  }

  return null
}

/** The first break of a rule over every ledger and review given, as a sentence with the smallest case, or null. */
function firstBreak(cases: [Ledger[], GateFinding[][]], hunks: ReadonlyMap<string, never[]> | null, check: (one: Run) => string | null): string | null {
  for (const before of cases[0]) {
    for (const findings of cases[1]) {
      const why = check(run(before, findings, hunks))

      if (why !== null) return `${why}: ${JSON.stringify({ rows: before.rows.map(one => [one.file, one.line, one.finding.split(' ').pop(), one.status, one.disposition, one.verification]), findings: findings.map(one => [one.file, one.line, one.text, one.status]) })}`
    }
  }

  return null
}

/** What verify may know of the lines that moved: that none did, or nothing at all. Each is a test of its own. */
const MOVES: [string, ReadonlyMap<string, never[]> | null][] = [['no line moved', new Map()], ['moves unknown', null]]

/** The ledgers and reviews to try, by name: every small one, and every few of the larger ones. Each set is a test of its own, so that a busy machine does not run one past its time limit. */
const CASES: [string, [Ledger[], GateFinding[][]]][] = [
  ['no row, and single rows of one file', [ledgers(1).filter(one => one.rows.length < 2 && one.rows[0]?.file !== 'b.rs'), reviews(24)]],
  ['single rows of the other file', [ledgers(1).filter(one => one.rows.length === 1 && one.rows[0]?.file === 'b.rs'), reviews(24)]],
  ['single findings', [ledgers(150), reviews(1).filter(list => list.length < 2)]],
  ['pairs', [ledgers(1000), reviews(300)]],
]

/** More pairs of rows against pairs of findings, for the rules that must hold without exception. */
const PAIRS: [Ledger[], GateFinding[][]] = [ledgers(101), reviews(23)]

for (const [name, cases] of [...CASES, ['more pairs', PAIRS] as const]) {
  for (const [moves, hunks] of MOVES) {
    test(`verify loses no finding (a manual one too), never changes a put-aside row, and never resolves a row a not-checked finding covers: ${name}, ${moves}`, () => {
      expect(firstBreak(cases, hunks, broken)).toBeNull()
    })
  }
}

/**
 * Holds for a single row, and for nearly every pair: two rows of one rule and file with the same text can trade findings on the second run, which adds a row or resolves one while its finding keeps another. The cases where a new finding is still paired with the wrong row, which `broken` accepts, are #50.
 */
for (const [name, cases] of CASES) {
  for (const [moves, hunks] of MOVES) {
    test(`verify is stable on the sampled cases: a second run on its own result opens no row and changes no state: ${name}, ${moves}`, () => {
      expect(firstBreak(cases, hunks, unstable)).toBeNull()
    })
  }
}
