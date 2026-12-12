import type { EngineInterface } from 'claude-code'

import { type AnswerHome, answersOf, type Decision, findingKey, gateKey, keepGateAnswers, recordDecisions } from '../decisions'
import { messageOf } from '../errors'
import type { GateRow } from '../records'

/** What carrying the person's answers to a gate's rows did: the rows waiting that are answered, each with its answer, and why it failed, or null. */
export type Carried = { rows: { id: string; answer: string }[]; failure: string | null }

/**
 * Answers the rows of a gate that wait on the person and were already answered as review lines:
 * the answer is kept for the row where `decide` reads it, and recorded so the Needs you tab does
 * not ask again; the latest answer to the row or to its finding counts. A row counts only for the exact finding the person read, its whole one-line
 * text including rule, file and line, and only from the mod's own store, never `decisions.json`.
 */
export async function carryAnswers($: EngineInterface, home: AnswerHome, rows: readonly GateRow[]): Promise<Carried> {
  try {
    const answers = await answersOf($, home.repo, home.branch)
    const already: Carried['rows'] = []
    const carried = rows.flatMap(row => {
      const key = gateKey(row.id, row.finding)
      const given = row.disposition === 'needs-decision' ? answers.findLast(answer => answer.key === key || answer.key === findingKey(row.finding)) : undefined

      if (given?.key === key) already.push({ id: row.id, answer: given.answer })

      return given === undefined || given.key === key ? [] : [{ key, kind: 'gate', id: row.id, subject: row.finding, question: row.finding, answer: given.answer, at: given.at, note: given.note } satisfies Decision]
    })

    if (carried.length === 0) return { rows: already, failure: null }

    await keepGateAnswers($, home.repo, home.branch, carried)

    return { rows: [...already, ...carried.map(({ id, answer }) => ({ id, answer }))], failure: await recordDecisions($, home, carried) }
  } catch (error: unknown) {
    return { rows: [], failure: `The person's answers to the review lines could not be carried to the gate rows: ${messageOf(error)}` }
  }
}
