import type { EngineInterface, RenderElement, RenderSurface } from 'claude-code'

import { reviewKey } from '../decisions'
import type { GateRow, ReviewResult } from '../records'
import { orTell, messageOf } from '../errors'
import { isStaleIn, placeIn } from '../inbox/cards'
import type { InboxItem } from '../inbox/collect'
import { keepOnly, readUnfolded, turnTo } from '../inbox/expanded'
import { focusOn, openAt } from '../inbox/focus'
import { readQuestions } from '../inbox/questions'
import { inTabOrder } from '../inbox/sections'
import { tellLead } from '../lead-message'
import { scopedInbox } from '../scope/inbox'
import { scopedCheckouts } from '../scope/model'
import { readScope } from '../scope/state'
import { goTo } from '../seats'
import { shownItems } from '../view/inbox'
import { firstControl, innerColumns } from '../view/inbox-card'
import { type DrawnText, prepareTexts } from '../view/markdown'
import type { Elements } from '../view/shared'
import type { ReviewActions, ReviewView } from '../view/review'
import { type Block, type ReviewPlan, bodyOf, bodyOfRow, openKey, openableKeys, planReview } from '../view/review-plan'
import { withCode } from './code'
import { manualFinding } from './model'

/** What Needs you holds of the review: the item that answers each finding or gate row of the plan, by the key the tab draws it under; or why Needs you could not be read. */
type Waiting = { waits: ReadonlyMap<string, string>; unread: string | null }

/** What Needs you holds of the review, read now. Needs you not being readable does not stop the tab: it says so, and the findings and gate rows draw without a way there. */
async function waitingIn($: EngineInterface, plan: ReviewPlan): Promise<Waiting> {
  return itemsOfInbox($).then(
    items => ({ waits: waitingFor(plan, items), unread: null }),
    (error: unknown) => ({ waits: new Map<string, string>(), unread: messageOf(error) }),
  )
}

/** The items of Needs you as its cards are numbered. */
async function itemsOfInbox($: EngineInterface): Promise<InboxItem[]> {
  return inTabOrder(await scopedInbox($, await readQuestions($)))
}

/** The key each manual finding and waiting gate row of the plan is drawn under, with the key of the item in Needs you that answers it. */
function waitingFor(plan: ReviewPlan, items: readonly InboxItem[]): Map<string, string> {
  const answers = new Map<string, string>()

  for (const { checkout, findings, rows } of plan.blocks) {
    const mine = items.filter(({ settles }) => settles?.worktree === checkout.path)

    for (const { key, subject } of findings) {
      const { id, file, line, text } = subject.kind === 'result' ? subject.result : { id: '', file: null, line: null, text: '' }
      const finding = manualFinding({ id, file, line, text })
      const item = mine.find(({ kind, settles }) => kind === 'manual' && settles?.key === reviewKey(id, file) && settles.finding === finding)

      if (item !== undefined) answers.set(key, item.key)
    }

    for (const { key, row } of rows) {
      const item = mine.find(({ kind, settles }) => kind === 'decision' && settles?.id === row.id)

      if (item !== undefined) answers.set(key, item.key)
    }
  }

  return answers
}

/** Goes to the card in Needs you of an item. Beside the review, in the Workbench, the ring goes to the card too, so that the window scrolls to it; elsewhere the tab is shown. Rejects when the item no longer waits there, or with the engine's reason when the tab is not placed. */
async function answerIn($: EngineInterface, itemKey: string, isBeside: boolean) {
  const items = await itemsOfInbox($)
  const waiting = shownItems(items, [])[items.findIndex(({ key }) => key === itemKey)]

  if (waiting === undefined) throw new Error('it no longer waits in Needs you')

  if (isBeside) return openAt($, 'workbench', waiting, firstControl(waiting))

  await focusOn($, waiting.card)
  await goTo($, 'dock', 'inbox')
}

/** What the controls of the tab do. Each tells the person itself when it fails, and only the press that opens the pane is waited for. */
export function actionsOn($: EngineInterface, plan: ReviewPlan, waits: ReadonlyMap<string, string>, isBeside = false): ReviewActions {
  const keys = openableKeys(plan)

  return {
    open: key => void orTell($, 'The finding could not be opened', keepOnly($, key, keys)),
    turn: (key, part) => void orTell($, 'The text could not be turned', turnTo($, key, part)),
    answer: key => orTell($, 'Needs you could not be shown', answerIn($, waits.get(key) ?? '', isBeside)),
    tell: message => void orTell($, 'The lead could not be told', tellLead($, message)),
  }
}

/** The open item: a finding with the review line it is and the block of the checkout it is in, or a gate row. */
type Opened = { kind: 'finding'; key: string; result: ReviewResult; block: Block } | { kind: 'row'; key: string; row: GateRow }

/** The open finding or gate row of the plan; null when the tab has none, and for a tool that failed to run, which has no text and no code. */
function openedIn(plan: ReviewPlan, key: string | null): Opened | null {
  for (const block of plan.blocks) {
    const found = block.findings.find(finding => finding.key === key)
    const gate = block.rows.find(row => row.key === key)

    if (found?.subject.kind === 'result') return { kind: 'finding', key: found.key, result: found.subject.result, block }

    if (gate !== undefined) return { kind: 'row', key: gate.key, row: gate.row }
  }

  return null
}

/** The texts of the open item to draw as Markdown in `columns`: one part of a finding's text, or of a gate row's finding and reason each; none when nothing is open. */
function textsOf(opened: Opened | null, part: number, columns: number): DrawnText[] {
  if (opened === null) return []

  if (opened.kind === 'row') {
    const { finding, reason } = bodyOfRow(opened.row, part)

    return [
      ...(finding === null ? [] : [{ id: `finding-${opened.key}`, text: finding, columns }]),
      ...(reason === null ? [] : [{ id: `reason-${opened.key}`, text: reason, columns }]),
    ]
  }

  const body = bodyOf(opened.result, part, columns)

  return body === null ? [] : [{ id: `body-${opened.key}`, text: body.text, columns }]
}

/** The wanted texts of the open item as they are drawn, with the code of a finding. */
async function drawnTexts($: EngineInterface, { elements, surface }: Drawn, opened: Opened | null, wanted: readonly DrawnText[]): Promise<ReadonlyMap<string, RenderElement>> {
  const texts = await prepareTexts($, { surface, elements }, wanted)

  if (opened?.kind !== 'finding') return texts

  const { key, result, block } = opened

  return withCode($, elements, key, { fix: result.fix, isFixLong: result.isFixLong, place: placeIn(block.checkout, result), isStale: isStaleIn(block.checkout) }, texts)
}

/** What the tab is drawn on: the element table and the kind of the surface, the columns it has, and whether Needs you stands beside it. */
export type Drawn = { elements: Elements; surface: RenderSurface; columns: number; isBeside: boolean }

/** What the Review tab is drawn from but its columns, the texts of it that are drawn as Markdown, as they are stored, and what its controls do. Only the worktrees of the work the scope shows are reviewed here; rejects when the scope cannot be read. Only the open finding or gate row has its text drawn as Markdown and its code read, so the drawing stays small whatever a review holds. */
export async function reviewView($: EngineInterface, drawn: Drawn): Promise<{ view: Omit<ReviewView, 'columns'>; wanted: readonly DrawnText[]; actions: ReviewActions }> {
  const plan = planReview(scopedCheckouts(await readScope($)))
  const { open: unfolded, parts } = await readUnfolded($)
  const open = openKey(plan, unfolded)
  const opened = openedIn(plan, open)
  const waiting = await waitingIn($, plan)
  const wanted = textsOf(opened, parts[open ?? ''] ?? 0, innerColumns(drawn.columns))
  const texts = await drawnTexts($, drawn, opened, wanted)

  return {
    view: { plan, open, parts, texts, waits: new Set(waiting.waits.keys()), unread: waiting.unread },
    wanted,
    actions: actionsOn($, plan, waiting.waits, drawn.isBeside),
  }
}
