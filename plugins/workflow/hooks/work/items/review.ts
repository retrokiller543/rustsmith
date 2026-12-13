import type { EngineInterface } from 'claude-code'

import { fieldsOf, updateStore } from '../decisions'
import { sha256Hex } from '../records'
import { board } from '../state'
import { planDetail, planTitle } from './checks'
import type { PlanItem, ReadyPlan, Stack } from './model'
import { entriesOf, itemsIn, readStack } from './registry'

/** The person's answer to a finished draft: whether it approves the plan, and the answer as they sent it. */
export type PlanAnswer = { isApproved: boolean; text: string; at: string }

/** A finished draft as the person was shown it: its exact text with the digest that names it, the stacks read from it, and their answer once they gave one. It is withdrawn for good once the draft read otherwise while the plan was not approved. The text stays here after the approval, since the freeze compares every edit with it. */
export type PlanReview = { slug: string; digest: string; text: string; stacks: Stack[]; answer: PlanAnswer | null; isWithdrawn: boolean }

/** What the person did on the tab: the option they picked, their note, and the two as sent. */
export type TabAnswer = { choice: string | null; note: string; text: string; at: string }

const APPROVE = 'approve'
const ANSWER_LOST = 'this plan approval was not kept'

/** Where a repository's shown drafts and the person's answers are kept in the mod's store, which no agent can write. */
export function reviewsKey(repo: string): string {
  return `workflow:plan-reviews:${repo}`
}

function readReview(raw: unknown): PlanReview | null {
  const { slug, digest, text, stacks, answer, isWithdrawn } = fieldsOf(raw)
  const read = Array.isArray(stacks) ? stacks.map(readStack) : [null]

  if (typeof slug !== 'string' || typeof digest !== 'string' || typeof text !== 'string') return null

  return read.every(stack => stack !== null) ? { slug, digest, text, stacks: read, answer: readAnswer(answer), isWithdrawn: isWithdrawn === true } : null
}

/** The shown drafts a stored value holds. Throws an `ItemsUnreadableError` when it is of a version or shape this one does not read. */
function parseReviews(raw: unknown, repo: string): PlanReview[] {
  return entriesOf(raw, 'reviews', repo).map(readReview).filter(review => review !== null)
}

/** Whether a shown draft is this one, the same text of the same plan, and still stands. */
function isAbout(one: PlanReview, { slug, digest }: { slug: string; digest: string }): boolean {
  return one.slug === slug && one.digest === digest && !one.isWithdrawn
}

/** The draft of a plan that was shown last, or null. */
function latestOf(held: readonly PlanReview[], slug: string): PlanReview | null {
  return held.findLast(one => one.slug === slug) ?? null
}

/** Changes the shown drafts of a repository; entries that do not read are kept. Rejects with an `ItemsUnreadableError` when the stored value is of a version or shape this one does not read. */
async function changeReviews($: EngineInterface, repo: string, change: (held: PlanReview[]) => PlanReview[]) {
  await updateStore($, reviewsKey(repo), { what: `the plan approvals of ${repo}`, lost: ANSWER_LOST }, held => {
    const unread = entriesOf(held, 'reviews', repo).filter(entry => readReview(entry) === null)

    return { version: 1, reviews: [...unread, ...change(parseReviews(held, repo))] }
  })
}

/** The draft of a plan the person was shown last, with their answer; null when they were shown none. Rejects with an `ItemsUnreadableError` as `changeReviews` does. */
export async function reviewOf($: EngineInterface, repo: string, slug: string): Promise<PlanReview | null> {
  return latestOf(parseReviews(await $.store.get(reviewsKey(repo)), repo), slug)
}

/** The text the person approved a plan with: the one the digest in the registry names, whatever was shown since, from the store or else from the draft file when it still holds it. Null when neither does. */
export async function approvedText($: EngineInterface, repo: string, { slug, draft, approved }: PlanItem): Promise<string | null> {
  const digest = approved?.digest
  const stored = parseReviews(await $.store.get(reviewsKey(repo)), repo).find(one => one.slug === slug && one.digest === digest)

  if (stored !== undefined) return stored.text

  const text = (await $.fs.exists(draft)) ? await $.fs.read(draft) : null

  return text !== null && (await sha256Hex(text)) === digest ? text : null
}

/** Keeps a draft as the one the person is asked about; answers the one kept, which is the one shown last when the person approved this very text in it. Another text they approved stays beside it, since another process of the session may be recording that approval right now. */
export async function askReview($: EngineInterface, repo: string, review: PlanReview): Promise<PlanReview> {
  let kept = review

  await changeReviews($, repo, held => {
    const latest = latestOf(held, review.slug)
    const others = held.filter(one => one.slug !== review.slug || (one.answer?.isApproved === true && one.digest !== review.digest))

    kept = latest?.answer?.isApproved === true && isAbout(latest, review) ? latest : review

    return [...others, kept]
  })

  return kept
}

/** Withdraws what the person was shown, unless the plan was shown again by now. */
async function withdraw($: EngineInterface, repo: string, review: PlanReview) {
  await changeReviews($, repo, held => held.map(one => (isAbout(one, review) ? { ...one, isWithdrawn: true } : one)))
}

/** Forgets every draft shown of a plan, with the text the person approved, as its entry ends. */
export async function dropReviews($: EngineInterface, repo: string, slug: string) {
  await changeReviews($, repo, held => held.filter(one => one.slug !== slug))
}

/** What the person answered on the tab, as it is kept: only Approve, picked or written as the whole note, approves. */
export function answerOf({ choice, note, text, at }: TabAnswer): PlanAnswer {
  return { isApproved: (choice ?? note).trim().toLowerCase() === APPROVE, text, at }
}

/** An answer as the store holds it, or null. */
export function readAnswer(raw: unknown): PlanAnswer | null {
  const { isApproved, text, at } = fieldsOf(raw)

  return typeof isApproved === 'boolean' && typeof text === 'string' && typeof at === 'string' ? { isApproved, text, at } : null
}

/** Keeps the person's answer to the draft they were shown and takes it off the tab. Rejects when that draft was withdrawn or shown again in between. */
export async function answerReview($: EngineInterface, plan: ReadyPlan, given: TabAnswer) {
  const { repo, slug } = plan
  const answer = answerOf(given)

  await changeReviews($, repo, held => {
    const latest = latestOf(held, slug)

    if (latest === null || !isAbout(latest, plan)) throw new Error('its draft changed or it was shown again since; answer the new item')

    return held.map(one => (one === latest ? { ...one, answer } : one))
  })
  board.readyPlans.set(repo, (board.readyPlans.get(repo) ?? []).filter(plan => plan.slug !== slug))
}

/** Reads onto the board the drafts of this session that wait on the person: shown and not answered. One whose file no longer holds the text they were shown is withdrawn, answered or not, so changing the file back does not bring it back. */
export async function loadReadyPlans($: EngineInterface, repo: string): Promise<void> {
  const drafts = (await itemsIn($, repo)).filter((item): item is PlanItem => item.kind === 'plan' && item.approved === null)
  const session = drafts.length === 0 ? null : await $.session.id()
  const ready: ReadyPlan[] = []

  for (const { slug, draft } of drafts.filter(plan => plan.session === session)) {
    const review = await reviewOf($, repo, slug)

    if (review === null || review.isWithdrawn) continue

    const { digest, text, stacks, answer } = review

    if (!(await $.fs.exists(draft)) || (await $.fs.read(draft)) !== text) await withdraw($, repo, review)
    else if (answer === null) ready.push({ repo, slug, digest, title: planTitle(text, slug), detail: planDetail(draft, stacks, text), text })
  }

  board.readyPlans.set(repo, ready)
}
