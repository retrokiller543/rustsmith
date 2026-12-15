import type { RenderElement } from 'claude-code'

import type { Draft } from '../../../types'
import { draftText } from '../inbox/answers'
import { CHIP } from '../inbox/cards'
import type { Held, InboxItem, InboxKind } from '../inbox/collect'
import type { Unfolded } from '../inbox/expanded'
import { hanging, linesOf } from '../one-line'
import { type CardTone, card, chip, choiceButtons, placeLink, pullLink, shownLabel } from './card'
import { codeId } from './finding-code'
import { type FieldRoom, rowsFor } from './field-rows'
import type { DrawnText } from './markdown'
import { partsOf, revealed, shownLine } from './plan-text'
import type { Elements } from './shared'

/** What the controls of a card do: open it, pick an option, take what is typed in the answer field with the room that has, keep or undo the answer, read a plan or fold its text again, turn to another part of a long text, or put a notice away. The press that reads a plan has to wait for it, since it may open the Reader. */
export type CardActions = {
  open: (shown: Shown) => void
  choose: (shown: Shown, option: string) => void
  type: (shown: Shown, text: string, room: FieldRoom) => void
  note: (shown: Shown, text: string) => void
  undo: (shown: Shown) => void
  read: (shown: Shown) => Promise<void>
  toggle: (shown: Shown) => void
  turn: (shown: Shown, part: number) => void
  seen: (shown: Shown) => void
}

/** One item as it is drawn: its element id, the key of its card, which no other card has even when two items share theirs, and the answer drafted for it. */
export type Shown = { item: InboxItem; id: string; card: string; draft: Draft | undefined }

/** What the open item needs besides: what is unfolded, what is typed in its answer field, its texts as they are drawn, by id, the columns it has for them and the rows the pane may show at once, whether the pane is the Reader, which always shows the text of a plan, whether an approval is for the stored text of a plan, which is false only once that was checked, and whether its title, what it says of itself or its body is cut here, so that it is not drawn as the exact text. */
export type Opened = { unfolded: Unfolded; typed: string; texts: ReadonlyMap<string, RenderElement>; columns: number; bodyRows: number; isReading: boolean; isExact: boolean; isCut: boolean }

/** The part of a body that is shown: its text, where that starts in the body, its index and how many parts there are. */
export type Part = { text: string; start: number; at: number; count: number }

/** What the top of an item says besides: which of the items it is, empty when the pane does not say, whether a list beside it holds the button that opens it, and whether an approval is for the stored text. */
export type HeadLook = { position: string; isListed: boolean; isExact: boolean }

const CARD_CHROME = 4
const BLANK_TITLE = '–'
const EXACT = 'exact text kept'
const NOTICES: ReadonlySet<InboxKind> = new Set(['done', 'handoff'])

/** What an item says in place of its answer, by why it is not answered here. */
export const HELD_LINE: Readonly<Record<Held, string>> = {
  elsewhere: 'Answer this in the session that builds it',
  unknown: 'Until the work items are read, nobody can tell which session answers this',
}

/** The keys of the two answers to a plan: approve it, or ask for changes. */
const PLAN_KEYS = ['a', 'c'] as const

/** The colour of each kind of item. */
export const TONE: Record<InboxKind, CardTone> = {
  question: 'warning',
  approval: 'warning',
  decision: 'error',
  manual: 'warning',
  plan: 'warning',
  ready: 'planMode',
  consent: 'warning',
  blocked: 'error',
  handoff: 'success',
  done: 'success',
}

/** The columns inside a card in a pane `columns` wide. */
export function innerColumns(columns: number): number {
  return Math.max(1, columns - CARD_CHROME)
}

/** Whether an item takes an answer here: a notice is only put away, and an item that another session holds, or that nobody knows who holds, is not answered here. */
export function isAnswerable({ kind, held }: InboxItem): boolean {
  return !NOTICES.has(kind) && held === undefined
}

/** The element the ring goes to when an item is opened: its first option, a plan's Read, a notice's Seen, or else the answer field. */
export function firstControl({ item, id }: Shown): string {
  if (item.approves !== undefined) return `more-${id}`

  if (item.held !== undefined) return `open-${id}`

  if (!isAnswerable(item)) return `seen-${id}`

  return item.options.length > 0 ? `choice-${id}-0` : `answer-${id}`
}

/** The part of an item's body that is shown; null when it has none, and for a plan that is not unfolded on its card. */
export function partOf({ item, card: key }: Shown, { unfolded: { open, parts }, isReading }: Pick<Opened, 'unfolded' | 'isReading'>): Part | null {
  if (item.body === '' || (item.approves !== undefined && !isReading && !open.includes(key))) return null

  const all = partsOf(item.body)
  const at = Math.min(Math.max(0, parts[key] ?? 0), all.length - 1)

  return { text: all[at] ?? '', start: all.slice(0, at).join('').length, at, count: all.length }
}

/** The details of an item's options that say something, as texts to draw. */
export function detailTexts({ item, id }: Shown, columns: number): DrawnText[] {
  return item.options.map((option, index) => ({ id: `detail-${id}-${index}`, text: option.detail, columns })).filter(({ text }) => text !== '')
}

/** The texts of an open card to draw as Markdown: the shown part of its body, and the detail of each option, but for a held item, which offers none. */
export function textsOf(shown: Shown, opened: Pick<Opened, 'unfolded' | 'columns' | 'isReading'>): DrawnText[] {
  const part = partOf(shown, opened)
  const body = part === null ? [] : [{ id: `body-${shown.id}`, text: part.text, columns: opened.columns }]

  return [...body, ...(shown.item.held === undefined ? detailTexts(shown, opened.columns) : [])]
}

/** The title of an item on one line; never blank. */
export function titleOf({ title }: InboxItem): string {
  return shownLine(title) || BLANK_TITLE
}

/** The dim line under a title: what the item says of itself, that an approval is about the exact text when `isExact` says that is known, and, while the card is folded, its address and what a question offers. */
function dimLine(item: InboxItem, isOpen: boolean, isExact: boolean): string {
  const offers = !isOpen && item.kind === 'question' ? item.options.map(option => option.label).join(' / ') : ''
  const address = isOpen ? '' : (item.url ?? '')

  return shownLine([item.meta, item.isExact && isExact ? EXACT : '', address, offers].filter(part => part !== '').join(' · '))
}

/** What tells the kind of an item at a glance: a tick once it is answered, its chip, or a question mark. */
function kindMark(elements: Elements, { kind }: InboxItem, isAnswered: boolean) {
  const { Text } = elements
  const name = CHIP[kind]

  if (isAnswered) return <Text color="success">✓</Text>

  return name === null ? <Text color="warning">?</Text> : chip(elements, name, TONE[kind])
}

/** An item that is not open: its title and one dim line, or its title and answer. Pressing it anywhere opens it. The stored text of a plan is checked only once it is open, so nothing is said of it here. */
export function foldedCard(elements: Elements, shown: Shown, actions: CardActions) {
  const { Box, Text, Button } = elements
  const { item, id, draft } = shown
  const answer = draft === undefined ? null : shownLine(draftText(draft))
  const about = dimLine(item, false, item.approves === undefined)

  return card(
    elements,
    { id, tone: answer === null ? TONE[item.kind] : 'success', isFocused: false },
    <Button key={`open-${id}`} plain label={titleOf(item)} onPress={() => actions.open(shown)}>
      <Box flexDirection="column">
        <Box columnGap={1}>
          <Box flexShrink={0}>{kindMark(elements, item, answer !== null)}</Box>
          <Text bold={answer === null} wrap="truncate-end">{titleOf(item)}</Text>
          {answer !== null && <Text color="success" wrap="truncate-end">{answer}</Text>}
        </Box>
        {answer === null && about !== '' && <Text dimColor wrap="truncate-end">{about}</Text>}
      </Box>
    </Button>,
  )
}

/** The shown part of a body, with what a plan says above its text, which is never called the exact one while `isCut` says that it is cut, and the number of the part when there are several. */
export function bodyBlock({ Box, Text }: Elements, { item, id }: Shown, { at, count }: Part, text: RenderElement | undefined, { isExact, isCut }: Pick<Opened, 'isExact' | 'isCut'>) {
  const part = count === 1 ? '' : `part ${at + 1} of ${count}`
  const claim = item.approves === undefined ? '' : !isExact ? 'This is not the text you would approve' : isCut ? 'This is only a piece of the text you approve' : 'This is the exact text you approve'
  const note = claim === '' ? part : `${[claim, part].filter(one => one !== '').join(', ')}:`

  return (
    <Box key={`context-${id}`} flexDirection="column" marginTop={1}>
      {item.approves !== undefined && <Text dimColor>{revealed(item.approves.detail)}</Text>}
      {note !== '' && <Text>{note}</Text>}
      {text}
    </Box>
  )
}

/** The buttons that move through a body: Read or Less on the card of a plan, Back and Next for a text of several parts. */
function readingButtons({ Box, Button }: Elements, shown: Shown, part: Part | null, isReading: boolean, actions: CardActions) {
  const { item, id } = shown
  const hasFold = item.approves !== undefined && !isReading
  const hasBack = part !== null && part.at > 0
  const hasNext = part !== null && part.at < part.count - 1

  if (!hasFold && !hasBack && !hasNext) return null

  return (
    <Box key={`reading-${id}`} flexWrap="wrap" columnGap={1}>
      {hasFold && <Button key={`more-${id}`} label={part === null ? 'Read' : 'Less'} onPress={() => (part === null ? actions.read(shown) : actions.toggle(shown))} />}
      {hasBack && <Button key={`back-${id}`} label="Back" onPress={() => actions.turn(shown, part.at - 1)} />}
      {hasNext && <Button key={`next-${id}`} label="Next" onPress={() => actions.turn(shown, part.at + 1)} />}
    </Box>
  )
}

/** The mod's own answers to a plan, each with its letter, so they never read as options an agent offers. */
function planAnswers({ Box, Button }: Elements, shown: Shown, actions: CardActions) {
  const { item, id, draft } = shown

  return (
    <Box key={`choices-${id}`} flexWrap="wrap" columnGap={1}>
      {item.options.map((option, index) => (
        <Button
          key={`choice-${id}-${index}`}
          label={[shownLabel(option), PLAN_KEYS[index]].filter(part => part !== undefined).join(' ')}
          hotkey={PLAN_KEYS[index]}
          variant={draft?.choice === option.label ? 'primary' : undefined}
          onPress={() => actions.choose(shown, option.label)}
        />
      ))}
    </Box>
  )
}

/** What an item offers as answers, under the recommended one by name when there is one. */
function offers(elements: Elements, shown: Shown, { texts, columns }: Opened, actions: CardActions) {
  const { Box, Text } = elements
  const { item, id, draft } = shown
  const recommended = item.options.find(option => option.isRecommended)
  const picked = draft?.picks ?? (draft === undefined || draft.choice === null ? [] : [draft.choice])
  const details = new Map(
    item.options.flatMap((_, index) => {
      const drawn = texts.get(`detail-${id}-${index}`)

      return drawn === undefined ? [] : [[index, drawn] as const]
    }),
  )

  if (item.options.length === 0 || item.held !== undefined) return null

  if (item.approves !== undefined) return planAnswers(elements, shown, actions)

  return (
    <Box key={`offers-${id}`} flexDirection="column" marginTop={1}>
      {choiceButtons(elements, { id, options: item.options, picked, isFocused: true, columns, details }, option => actions.choose(shown, option.label))}
      {recommended !== undefined && <Text dimColor>{`Recommended: ${shownLabel(recommended)}`}</Text>}
    </Box>
  )
}

/** The answer so far, line by line, each drawn as a one-line text is, and those after the first under the arrow before it. */
function shownAnswer(draft: Draft): string {
  return hanging(linesOf(draftText(draft)).map(shownLine).join('\n'))
}

/** What the answer field asks for: an answer, a note to go with the choice, or a replacement of the note. */
function placeholderFor(draft: Draft | undefined): string {
  if (draft === undefined) return 'Answer in your own words…'

  return draft.note === '' ? 'Add a note…' : 'Replace the note…'
}

/** The end of an open card: the field for an answer or a note, Seen on a notice, or the line that says why a held item is not answered here. The box is as wide as the room inside the card, `columns`, since the engine wraps what is typed at the width of the box that holds the field, and at that of the whole pane without one. The field is as tall as what is typed in it, as far as the window shows that, since the engine scrolls the top of a taller text out of sight. */
function closing({ Box, Button, Input, Text }: Elements, shown: Shown, { typed, columns, bodyRows }: Pick<Opened, 'typed' | 'columns' | 'bodyRows'>, actions: CardActions) {
  const { item, id, draft } = shown
  const room = { columns, bodyRows }

  if (item.held !== undefined) return <Box key={`held-${id}`} marginTop={1}><Text dimColor>{HELD_LINE[item.held]}</Text></Box>

  return (
    <Box key={`closing-${id}`} width={columns} marginTop={1}>
      {isAnswerable(item) ? (
        <Input
          key={`answer-${id}`}
          placeholder={placeholderFor(draft)}
          submitLabel="Keep"
          rows={rowsFor(typed, room)}
          onInput={value => actions.type(shown, value, room)}
          onSubmit={value => actions.note(shown, value)}
        />
      ) : (
        <Button key={`seen-${id}`} label="Seen" onPress={() => actions.seen(shown)} />
      )}
    </Box>
  )
}

/** The top of an open item: its chip, place and position, its title, what it says of itself and its address. */
export function itemHead(elements: Elements, shown: Shown, { position, isListed, isExact }: HeadLook, actions: CardActions) {
  const { Box, Text, Button } = elements
  const { item, id } = shown
  const about = dimLine(item, true, isExact)
  const hasChip = CHIP[item.kind] !== null
  const title = (
    <Box columnGap={1}>
      {!hasChip && <Box flexShrink={0}>{kindMark(elements, item, false)}</Box>}
      <Text bold>{titleOf(item)}</Text>
    </Box>
  )

  return (
    <Box key={`head-${id}`} flexDirection="column">
      {(hasChip || item.place !== null || position !== '') && (
        <Box flexWrap="wrap" columnGap={1} justifyContent="space-between">
          {hasChip && <Box flexShrink={0}>{kindMark(elements, item, false)}</Box>}
          {item.place !== null && placeLink(elements, item.place)}
          {position !== '' && <Text dimColor>{position}</Text>}
        </Box>
      )}
      {isListed ? title : <Button key={`open-${id}`} plain autoFocus label={titleOf(item)} onPress={() => actions.open(shown)}>{title}</Button>}
      {about !== '' && <Text dimColor>{about}</Text>}
      {item.url !== null && pullLink(elements, { label: item.url, target: item.url })}
    </Box>
  )
}

/** The end of an open item: the answer so far, the buttons that move through its text, what it offers and the field for a note. */
export function itemAnswer(elements: Elements, shown: Shown, opened: Opened, actions: CardActions) {
  const { Box, Text, Button } = elements
  const { id, draft } = shown

  return (
    <Box key={`answering-${id}`} flexDirection="column">
      {opened.texts.get(codeId(id))}
      {draft !== undefined && (
        <Box flexWrap="wrap" columnGap={1} marginTop={1}>
          <Text color="success">{`→ ${shownAnswer(draft)}`}</Text>
          <Button key={`undo-${id}`} label="Undo" onPress={() => actions.undo(shown)} />
        </Box>
      )}
      {readingButtons(elements, shown, partOf(shown, opened), opened.isReading, actions)}
      {offers(elements, shown, opened, actions)}
      {closing(elements, shown, opened, actions)}
    </Box>
  )
}

/** The item that has the focus, whole: its title and place, the switch between its two views when the pane has one, the text to read, the answer so far, what it offers and the field for a note. */
export function openCard(elements: Elements, shown: Shown, opened: Opened, actions: CardActions, switcher?: RenderElement) {
  const { Box } = elements
  const { item, id } = shown
  const part = partOf(shown, opened)

  return card(
    elements,
    { id, tone: TONE[item.kind], isFocused: true },
    <Box flexDirection="column">
      {itemHead(elements, shown, { position: '', isListed: false, isExact: opened.isExact && !opened.isCut }, actions)}
      {switcher}
      {part !== null && bodyBlock(elements, shown, part, opened.texts.get(`body-${id}`), opened)}
      {itemAnswer(elements, shown, opened, actions)}
    </Box>,
  )
}
