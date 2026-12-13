import type { EngineInterface } from 'claude-code'

import { fieldsOf, updateStore } from '../decisions'
import { board } from '../state'
import type { Consent, ConsentAbout } from './model'
import { CONSENT_KINDS, itemId } from './model'
import { endItem, entriesOf, itemsIn } from './registry'
import type { PlanAnswer, TabAnswer } from './review'
import { answerOf, readAnswer } from './review'

/** A question as it is kept, with the person's answer once they gave one. */
type KeptConsent = Consent & { answer: PlanAnswer | null }

const ANSWER_LOST = 'this answer was not kept'

/** Where a repository's questions about giving up or taking over work, and the person's answers, are kept in the mod's store, which no agent can write. */
export function consentsKey(repo: string): string {
  return `workflow:consents:${repo}`
}

function readConsent(raw: unknown, repo: string): KeptConsent | null {
  const { kind, id, owner, asker, approvedAt, askedAt, title, detail, answer } = fieldsOf(raw)
  const known = CONSENT_KINDS.find(candidate => candidate === kind)

  if (known === undefined || typeof id !== 'string' || typeof owner !== 'string' || typeof asker !== 'string' || typeof askedAt !== 'string') return null

  if (typeof title !== 'string' || typeof detail !== 'string' || (approvedAt !== null && typeof approvedAt !== 'string')) return null

  return { repo, kind: known, id, owner, asker, approvedAt, askedAt, title, detail, answer: readAnswer(answer) }
}

function parseConsents(raw: unknown, repo: string): KeptConsent[] {
  return entriesOf(raw, 'consents', repo).map(entry => readConsent(entry, repo)).filter(consent => consent !== null)
}

/** Whether two questions are about the same: what is to happen, to which item as it was approved, in whose hands, asked by whom, and in the same words, so an approval never covers what the person was not shown. */
function isSame(one: ConsentAbout, other: ConsentAbout): boolean {
  const isSameItem = one.kind === other.kind && one.id === other.id && one.owner === other.owner && one.asker === other.asker && one.approvedAt === other.approvedAt

  return isSameItem && one.title === other.title && one.detail === other.detail
}

/** Changes the questions of a repository; entries that do not read are kept. Rejects with an `ItemsUnreadableError` when the stored value is of a version or shape this one does not read. */
async function changeConsents($: EngineInterface, repo: string, change: (held: KeptConsent[]) => KeptConsent[]) {
  await updateStore($, consentsKey(repo), { what: `the answers about given-up work of ${repo}`, lost: ANSWER_LOST }, held => {
    const unread = entriesOf(held, 'consents', repo).filter(entry => readConsent(entry, repo) === null)

    return { version: 1, consents: [...unread, ...change(parseConsents(held, repo))] }
  })
}

/** The question asked about exactly this, with the person's answer; null when it was not asked. */
export async function consentOn($: EngineInterface, about: ConsentAbout): Promise<KeptConsent | null> {
  return parseConsents(await $.store.get(consentsKey(about.repo)), about.repo).find(one => isSame(one, about)) ?? null
}

/** Puts a question to the person in Needs you, in place of what this session asked about the item before. */
export async function askConsent($: EngineInterface, consent: Consent) {
  await changeConsents($, consent.repo, held => [...held.filter(one => one.id !== consent.id || one.kind !== consent.kind || one.asker !== consent.asker), { ...consent, answer: null }])
}

/** Keeps the person's answer to a question and takes it off the tab. Rejects when the question was asked anew or dropped in between. */
export async function answerConsent($: EngineInterface, consent: Consent, given: TabAnswer) {
  const { repo, askedAt } = consent
  const isAsked = (one: ConsentAbout & { askedAt: string }) => isSame(one, consent) && one.askedAt === askedAt

  await changeConsents($, repo, held => {
    if (!held.some(isAsked)) throw new Error('it was asked again or dropped since; answer the new item')

    return held.map(one => (isAsked(one) ? { ...one, answer: answerOf(given) } : one))
  })
  board.consents.set(repo, (board.consents.get(repo) ?? []).filter(one => !isAsked(one)))
}

/** Forgets one question, or every question about an item when it is named by its id. */
export async function dropConsents($: EngineInterface, repo: string, about: ConsentAbout | string) {
  await changeConsents($, repo, held => held.filter(one => (typeof about === 'string' ? one.id !== about : !isSame(one, about))))
}

/** Takes an item out of the registry, and with it every question asked about it, so no answer is left for work registered later under the same name. Answers whether it was there, held by `session` when one is given. */
export async function endAsked($: EngineInterface, repo: string, id: string, session: string | null = null): Promise<boolean> {
  const wasHeld = await endItem($, repo, id, session)

  if (wasHeld) await dropConsents($, repo, id)

  return wasHeld
}

/** Reads onto the board the questions this session asked that the person has not answered, while the item is still in the hands it was in. */
export async function loadConsents($: EngineInterface, repo: string): Promise<void> {
  const open = parseConsents(await $.store.get(consentsKey(repo)), repo).filter(one => one.answer === null)
  const items = open.length === 0 ? [] : await itemsIn($, repo)
  const session = open.length === 0 ? '' : await $.session.id()

  board.consents.set(
    repo,
    open.filter(one => one.asker === session && items.some(item => itemId(item) === one.id && item.session === one.owner)),
  )
}
