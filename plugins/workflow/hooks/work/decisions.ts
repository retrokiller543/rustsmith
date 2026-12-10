import type { EngineInterface } from 'claude-code'

import { readJson, recordsDir, writeRecord } from './record-files'

/** What a decision settles: a review line marked manual, or a gate row waiting on the person. */
export type DecisionKind = 'review' | 'gate'

/** The person's answer to one manual review line or gate row, kept so the question is not asked again. */
export type Decision = { key: string; kind: DecisionKind; id: string; subject: string; question: string; answer: string; at: string }

const FILE = 'decisions.json'

export function reviewKey(id: string, file: string | null): string {
  return `review:${id}:${file ?? ''}`
}

export function gateKey(id: string, finding: string): string {
  return `gate:${id}:${finding}`
}

function readDecision(raw: unknown): Decision | null {
  const entry = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : null
  const fields = ['key', 'id', 'subject', 'question', 'answer', 'at'] as const

  if (entry === null || fields.some(field => typeof entry[field] !== 'string')) return null

  if (entry.kind !== 'review' && entry.kind !== 'gate') return null

  return entry as unknown as Decision
}

export function parseDecisions(raw: unknown): Decision[] {
  const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : null

  if (record === null || record.version !== 1 || !Array.isArray(record.decisions)) return []

  return record.decisions.map(readDecision).filter(decision => decision !== null)
}

export async function readDecisions($: EngineInterface, worktree: string, branch: string | null): Promise<Decision[]> {
  return parseDecisions(await readJson($, `${recordsDir(worktree, branch)}/${FILE}`))
}

/** Adds decisions to a worktree's `decisions.json`, a newer answer to the same key replacing the older. */
export async function recordDecisions($: EngineInterface, worktree: string, branch: string | null, added: readonly Decision[]) {
  const kept = (await readDecisions($, worktree, branch)).filter(old => !added.some(fresh => fresh.key === old.key))

  await writeRecord($, worktree, branch, FILE, { version: 1, decisions: [...kept, ...added] })
}
