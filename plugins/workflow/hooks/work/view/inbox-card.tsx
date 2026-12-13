import type { RenderElement } from 'claude-code'

import type { Draft } from '../../../types'
import { locationOf } from '../gate/model'
import { draftText } from '../inbox/answers'
import { CHIP } from '../inbox/cards'
import type { InboxItem, InboxKind } from '../inbox/collect'
import type { Unfolded } from '../inbox/expanded'
import { type CardTone, card, chip, choiceButtons, fileLink, pullLink, shownLabel } from './card'
import { partsOf, revealed, shownLine } from './plan-text'
import { type Elements, baseName } from './shared'

/** What the controls of a card do: open it, pick an option, write or undo the answer, show or fold a plan's text, turn to another part of a long text, or put a notice away. */
export type CardActions = {
  open: (item: InboxItem) => void
  choose: (item: InboxItem, option: string) => void
  note: (item: InboxItem, text: string) => void
  undo: (item: InboxItem) => void
  toggle: (item: InboxItem) => void
  turn: (item: InboxItem, part: number) => void
  seen: (item: InboxItem) => void
}

/** One item as it is drawn: its element id and the answer drafted for it. */
export type Shown = { item: InboxItem; id: string; draft: Draft | undefined }

/** What the open card needs besides: what is unfolded, its texts as Markdown drawings by id, and the columns of the pane. */
export type Opened = { unfolded: Unfolded; texts: ReadonlyMap<string, RenderElement>; columns: number }

/** The part of a body that is shown: its text, its index and how many parts there are. */
type Part = { text: string; at: number; count: number }

const CARD_CHROME = 4
const BLANK_TITLE = '–'
const EXACT = 'exact text kept'
const NOTICES: ReadonlySet<InboxKind> = new Set(['done', 'handoff'])
/** The keys of the two answers to a plan: approve it, or ask for changes. */
const PLAN_KEYS = ['a', 'c'] as const

const TONE: Record<InboxKind, CardTone> = {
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

/** Whether an item takes an answer; a notice is only put away. */
export function isAnswerable({ kind }: InboxItem): boolean {
  return !NOTICES.has(kind)
}

/** The element the ring goes to when an item is opened: its first option, a plan's Read, a notice's Seen, or else the answer field. */
export function firstControl(item: InboxItem, id: string): string {
  if (item.approves !== undefined) return `more-${id}`

  if (!isAnswerable(item)) return `seen-${id}`

  return item.options.length > 0 ? `choice-${id}-0` : `answer-${id}`
}

/** The part of an item's body that is shown; null when it has none, and for a plan that is not unfolded. */
function partOf(item: InboxItem, { open, parts }: Unfolded): Part | null {
  if (item.body === '' || (item.approves !== undefined && !open.includes(item.key))) return null

  const all = partsOf(item.body)
  const at = Math.min(Math.max(0, parts[item.key] ?? 0), all.length - 1)

  return { text: all[at] ?? '', at, count: all.length }
}

/** The texts of an open card to draw as Markdown: the shown part of its body, and the detail of each option. */
export function textsOf({ item, id }: Shown, { unfolded, columns }: Omit<Opened, 'texts'>): { id: string; text: string; columns: number }[] {
  const body = partOf(item, unfolded)
  const details = item.options.map((option, index) => ({ id: `detail-${id}-${index}`, text: option.detail }))

  return [{ id: `body-${id}`, text: body?.text ?? '' }, ...details].filter(({ text }) => text !== '').map(text => ({ ...text, columns: innerColumns(columns) }))
}

function titleOf({ title }: InboxItem): string {
  return shownLine(title) || BLANK_TITLE
}

/** The dim line under a title: what the item says of itself, that an approval is about the exact text, and, while the card is folded, its address and what a question offers. */
function dimLine(item: InboxItem, isOpen: boolean): string {
  const offers = !isOpen && item.kind === 'question' ? item.options.map(option => option.label).join(' / ') : ''
  const address = isOpen ? '' : (item.url ?? '')

  return shownLine([item.meta, item.isExact ? EXACT : '', address, offers].filter(part => part !== '').join(' · '))
}

/** What tells the kind of an item at a glance: a tick once it is answered, its chip, or a question mark. */
function kindMark(elements: Elements, { kind }: InboxItem, isAnswered: boolean) {
  const { Text } = elements
  const name = CHIP[kind]

  if (isAnswered) return <Text color="success">✓</Text>

  return name === null ? <Text color="warning">?</Text> : chip(elements, name, TONE[kind])
}

/** An item that is not open: its title and one dim line, or its title and answer. Pressing it anywhere opens it. */
export function foldedCard(elements: Elements, { item, id, draft }: Shown, actions: CardActions) {
  const { Box, Text, Button } = elements
  const answer = draft === undefined ? null : shownLine(draftText(draft))
  const about = dimLine(item, false)

  return card(
    elements,
    { id, tone: answer === null ? TONE[item.kind] : 'success', isFocused: false },
    <Button key={`open-${id}`} plain label={titleOf(item)} onPress={() => actions.open(item)}>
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

/** The place an item is about as a link to the file, a relative path taken inside its worktree. */
function placeLink(elements: Elements, { worktree, file, line }: NonNullable<InboxItem['place']>) {
  const target = file.startsWith('/') ? file : `${worktree.replace(/\/+$/, '')}/${file}`

  return fileLink(elements, { label: locationOf({ file, line }, baseName) ?? '', target })
}

/** The shown part of a body, with what a plan says above its text and the number of the part when there are several. */
function bodyBlock({ Box, Text }: Elements, { item, id }: Shown, { at, count }: Part, text: RenderElement | undefined) {
  const part = count === 1 ? '' : `part ${at + 1} of ${count}`
  const note = item.approves === undefined ? part : `${['This is the exact text you approve', part].filter(one => one !== '').join(', ')}:`

  return (
    <Box key={`context-${id}`} flexDirection="column" marginTop={1}>
      {item.approves !== undefined && <Text dimColor>{revealed(item.approves.detail)}</Text>}
      {note !== '' && <Text>{note}</Text>}
      {text}
    </Box>
  )
}

/** The buttons that move through a body: Read or Less for a plan, Back and Next for a text of several parts. */
function readingButtons({ Box, Button }: Elements, { item, id }: Shown, part: Part | null, actions: CardActions) {
  const isPlan = item.approves !== undefined
  const hasBack = part !== null && part.at > 0
  const hasNext = part !== null && part.at < part.count - 1

  if (!isPlan && !hasBack && !hasNext) return null

  return (
    <Box key={`reading-${id}`} flexWrap="wrap" columnGap={1}>
      {isPlan && <Button key={`more-${id}`} label={part === null ? 'Read' : 'Less'} onPress={() => actions.toggle(item)} />}
      {hasBack && <Button key={`back-${id}`} label="Back" onPress={() => actions.turn(item, part.at - 1)} />}
      {hasNext && <Button key={`next-${id}`} label="Next" onPress={() => actions.turn(item, part.at + 1)} />}
    </Box>
  )
}

/** The mod's own answers to a plan, each with its letter, so they never read as options an agent offers. */
function planAnswers({ Box, Button }: Elements, { item, id, draft }: Shown, actions: CardActions) {
  return (
    <Box key={`choices-${id}`} flexWrap="wrap" columnGap={1}>
      {item.options.map((option, index) => (
        <Button
          key={`choice-${id}-${index}`}
          label={[shownLabel(option), PLAN_KEYS[index]].filter(part => part !== undefined).join(' ')}
          hotkey={PLAN_KEYS[index]}
          variant={draft?.choice === option.label ? 'primary' : undefined}
          onPress={() => actions.choose(item, option.label)}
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

  if (item.options.length === 0) return null

  if (item.approves !== undefined) return planAnswers(elements, shown, actions)

  return (
    <Box key={`offers-${id}`} flexDirection="column" marginTop={1}>
      {choiceButtons(elements, { id, options: item.options, picked, isFocused: true, columns: innerColumns(columns), details }, option => actions.choose(item, option.label))}
      {recommended !== undefined && <Text dimColor>{`Recommended: ${shownLabel(recommended)}`}</Text>}
    </Box>
  )
}

/** What the answer field asks for: an answer, a note to go with the choice, or a replacement of the note. */
function placeholderFor(draft: Draft | undefined): string {
  if (draft === undefined) return 'Answer in your own words…'

  return draft.note === '' ? 'Add a note…' : 'Replace the note…'
}

/** The end of an open card: the field for an answer or a note, or Seen on a notice. */
function closing({ Box, Button, Input }: Elements, { item, id, draft }: Shown, actions: CardActions) {
  return (
    <Box key={`closing-${id}`} marginTop={1}>
      {isAnswerable(item) ? (
        <Input key={`answer-${id}`} placeholder={placeholderFor(draft)} submitLabel="Keep" onSubmit={value => actions.note(item, value)} />
      ) : (
        <Button key={`seen-${id}`} label="Seen" onPress={() => actions.seen(item)} />
      )}
    </Box>
  )
}

/** The item that has the focus, whole: its title and place, the text to read, the answer so far, what it offers and the field for a note. */
export function openCard(elements: Elements, shown: Shown, opened: Opened, actions: CardActions) {
  const { Box, Text, Button } = elements
  const { item, id, draft } = shown
  const part = partOf(item, opened.unfolded)
  const about = dimLine(item, true)
  const hasChip = CHIP[item.kind] !== null

  return card(
    elements,
    { id, tone: TONE[item.kind], isFocused: true },
    <Box flexDirection="column">
      {(hasChip || item.place !== null) && (
        <Box flexWrap="wrap" columnGap={1} justifyContent="space-between">
          {hasChip && <Box flexShrink={0}>{kindMark(elements, item, false)}</Box>}
          {item.place !== null && placeLink(elements, item.place)}
        </Box>
      )}
      <Button key={`open-${id}`} plain autoFocus label={titleOf(item)} onPress={() => actions.open(item)}>
        <Box columnGap={1}>
          {!hasChip && <Box flexShrink={0}>{kindMark(elements, item, false)}</Box>}
          <Text bold>{titleOf(item)}</Text>
        </Box>
      </Button>
      {about !== '' && <Text dimColor>{about}</Text>}
      {item.url !== null && pullLink(elements, { label: item.url, target: item.url })}
      {part !== null && bodyBlock(elements, shown, part, opened.texts.get(`body-${id}`))}
      {draft !== undefined && (
        <Box flexWrap="wrap" columnGap={1} marginTop={1}>
          <Text color="success">{`→ ${shownLine(draftText(draft))}`}</Text>
          <Button key={`undo-${id}`} label="Undo" onPress={() => actions.undo(item)} />
        </Box>
      )}
      {readingButtons(elements, shown, part, actions)}
      {offers(elements, shown, opened, actions)}
      {closing(elements, shown, actions)}
    </Box>,
  )
}
