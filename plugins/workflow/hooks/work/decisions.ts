import type { EngineInterface } from 'claude-code'

import { messageOf } from './errors'
import { queue } from './queue'
import { readJson, recordsDir, writeRecord } from './record-files'

/** What a decision settles: a review line marked manual, or a gate row waiting on the person. */
export type DecisionKind = 'review' | 'gate'

/** The person's answer to one manual review line or gate row, kept so the question is not asked again. */
export type Decision = { key: string; kind: DecisionKind; id: string; subject: string; question: string; answer: string; at: string; note?: string }

/** What a review line or gate row left to the agent is recorded as, so it is not asked again. */
export const YOLO_ANSWER = 'left to the agent (yolo)'

/** A decision kept in the store of its repository, with the branch it was answered on. */
export type RememberedDecision = Decision & { branch: string | null }

/** Where answers are recorded: the worktree and branch whose `decisions.json` holds them, and the main worktree of their repository, which keys the mod's store. */
export type AnswerHome = { repo: string; worktree: string; branch: string | null }

/** The person's answer to one gate row or manual review line, kept in the mod's own store, which no agent can write: what they answered, or `YOLO_ANSWER`. */
export type GateAnswer = { branch: string | null; key: string; answer: string; note: string; at: string }

/** The person's reply to a gate row: what they answered and their note. */
export type GateReply = Pick<GateAnswer, 'answer' | 'note'>

const FILE = 'decisions.json'
const STORE_LIMIT = 500
const MAX_ATTEMPTS = 3
const ANSWERS_LOST = 'these answers were not kept'
const storing = queue()
const remembered = new Map<string, RememberedDecision[]>()

export function reviewKey(id: string, file: string | null): string {
  return `review:${id}:${file ?? ''}`
}

export function gateKey(id: string, finding: string): string {
  return `gate:${id}:${finding}`
}

/** The key under which the person's answer to a manual review line is kept for the gate: the whole one-line finding, as the gate row made from it will read, so only that finding is answered. */
export function findingKey(finding: string): string {
  return `finding:${finding}`
}

/** The fields of a stored entry: none when it is not an object. */
export function fieldsOf(raw: unknown): Record<string, unknown> {
  return typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
}

/** The entries a version-1 record lists under `field`; none when it is not such a record or the field is not a list. */
export function listOf(raw: unknown, field: string): unknown[] {
  const record = fieldsOf(raw)
  const entries = record[field]

  return record.version === 1 && Array.isArray(entries) ? entries : []
}

/** Adds fresh entries after the old ones, a fresh entry replacing an old one with the same key and branch, and keeps the last `STORE_LIMIT`. */
export function replaceByKeyAndBranch<T extends { key: string; branch: string | null }>(old: readonly T[], fresh: readonly T[]): T[] {
  const kept = old.filter(entry => !fresh.some(next => next.key === entry.key && next.branch === entry.branch))

  return [...kept, ...fresh].slice(-STORE_LIMIT)
}

function readDecision(raw: unknown): Decision | null {
  const entry = fieldsOf(raw)
  const fields = ['key', 'id', 'subject', 'question', 'answer', 'at'] as const

  if (fields.some(field => typeof entry[field] !== 'string')) return null

  if (entry.kind !== 'review' && entry.kind !== 'gate') return null

  return entry as unknown as Decision
}

export function parseDecisions(raw: unknown): Decision[] {
  return listOf(raw, 'decisions').map(readDecision).filter(decision => decision !== null)
}

export async function readDecisions($: EngineInterface, worktree: string, branch: string | null): Promise<Decision[]> {
  return parseDecisions(await readJson($, `${recordsDir(worktree, branch)}/${FILE}`))
}

export function rememberedKey(repo: string): string {
  return `workflow:decisions:${repo}`
}

export function parseRemembered(raw: unknown): RememberedDecision[] {
  return listOf(raw, 'decisions').flatMap(entry => {
    const decision = readDecision(entry)

    if (decision === null) return []

    const branch = fieldsOf(entry).branch

    return [{ ...decision, branch: typeof branch === 'string' ? branch : null }]
  })
}

/** Adds the answers to a repository's remembered decisions: a newer answer to the same key on the same branch replaces the older. */
export function mergeRemembered(old: readonly RememberedDecision[], added: readonly RememberedDecision[]): RememberedDecision[] {
  return replaceByKeyAndBranch(old, added.filter(decision => decision.answer !== YOLO_ANSWER))
}

/** Reads a repository's remembered decisions into the cache that `rememberedIn` answers from. */
export async function loadRemembered($: EngineInterface, repo: string): Promise<void> {
  remembered.set(repo, parseRemembered(await $.store.get(rememberedKey(repo))))
}

export function rememberedIn(repo: string): readonly RememberedDecision[] {
  return remembered.get(repo) ?? []
}

/** What a store key holds, for the error after its last try: `what` changed, so `lost` (`these answers were not kept`). */
export type StoreFailure = { what: string; lost: string }

/**
 * Changes one key of the mod's store: reads it with its version, merges, and writes only while the
 * version still stands. Another session's write in between makes the merge start again; after the
 * last try it throws, saying what changed and what was lost. Answers the value written.
 */
export async function updateStore<T>($: EngineInterface, key: string, failure: StoreFailure, merge: (held: unknown) => T): Promise<T> {
  return storing(async () => {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const held = await $.store.get(key, { isVersioned: true })
      const value = merge(held.value)
      const { isSet } = await $.store.set(key, value, { ifVersion: held.version })

      if (isSet) return value
    }

    throw new Error(`${failure.what} changed under every one of ${MAX_ATTEMPTS} attempts to add to them, so ${failure.lost}`)
  })
}

/** Keeps answers in the store of their repository, so other branches of it are offered them; rejects after the last try. */
export async function rememberDecisions($: EngineInterface, repo: string, branch: string | null, added: readonly Decision[]): Promise<void> {
  const answers = added.map(decision => ({ ...decision, branch }))
  const record = await updateStore($, rememberedKey(repo), { what: `the remembered decisions of ${repo}`, lost: ANSWERS_LOST }, held => ({
    version: 1,
    decisions: mergeRemembered(parseRemembered(held), answers),
  }))

  remembered.set(repo, record.decisions)
}

export function gateAnswersKey(repo: string): string {
  return `workflow:gate-answers:${repo}`
}

export function parseGateAnswers(raw: unknown): GateAnswer[] {
  return listOf(raw, 'answers').flatMap(item => {
    const { branch, key, answer, note, at } = fieldsOf(item)

    if (typeof key !== 'string' || typeof answer !== 'string' || typeof at !== 'string') return []

    if (branch !== null && typeof branch !== 'string') return []

    return [{ branch, key, answer, note: typeof note === 'string' ? note : '', at }]
  })
}

/** Keeps the person's answers to gate rows and manual review lines, YOLO included, in the store of their repository, the only place `decide` takes them from; rejects after the last try. */
export async function keepGateAnswers($: EngineInterface, repo: string, branch: string | null, added: readonly Decision[]): Promise<void> {
  const answers = added.map(decision => ({ branch, key: decision.key, answer: decision.answer, note: decision.note ?? '', at: decision.at }))

  await updateStore($, gateAnswersKey(repo), { what: `the gate answers of ${repo}`, lost: ANSWERS_LOST }, held => ({
    version: 1,
    answers: replaceByKeyAndBranch(parseGateAnswers(held), answers),
  }))
}

/** The person's answers kept for one branch, gate rows and review lines, as the Needs you tab kept them. */
export async function answersOf($: EngineInterface, repo: string, branch: string | null): Promise<GateAnswer[]> {
  return parseGateAnswers(await $.store.get(gateAnswersKey(repo))).filter(answer => answer.branch === branch)
}

/** The person's answers to the gate rows of one branch, by decision key, as the Needs you tab kept them. */
export async function gateAnswersIn($: EngineInterface, repo: string, branch: string | null): Promise<Map<string, GateReply>> {
  return new Map((await answersOf($, repo, branch)).map(answer => [answer.key, { answer: answer.answer, note: answer.note }]))
}

/**
 * Adds decisions to a worktree's `decisions.json`, then to the remembered decisions of its
 * repository. A newer answer replaces an older one only with the same key and the same question;
 * an answer to another question under the same key is kept beside it. Answers what could not be kept for
 * other branches, as a message for the person, or null.
 */
export async function recordDecisions($: EngineInterface, { repo, worktree, branch }: AnswerHome, added: readonly Decision[]): Promise<string | null> {
  const kept = (await readDecisions($, worktree, branch)).filter(old => !added.some(fresh => fresh.key === old.key && fresh.question === old.question))

  await writeRecord($, worktree, branch, FILE, { version: 1, decisions: [...kept, ...added] })

  return rememberDecisions($, repo, branch, added).then(
    () => null,
    (error: unknown) => `Answers could not be kept for other branches: ${messageOf(error)}`,
  )
}
