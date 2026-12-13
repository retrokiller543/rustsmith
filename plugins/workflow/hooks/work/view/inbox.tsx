import type { Draft } from '../../../types'
import { draftText } from '../inbox/answers'
import type { InboxItem, InboxKind } from '../inbox/collect'
import type { Unfolded } from '../inbox/expanded'
import { sectioned } from '../inbox/sections'
import { isYoloable } from '../inbox/yolo'
import { planBlock } from './plan-text'
import { type Elements, type Tone, uniqueKeys } from './shared'

/** What the tab's controls do: pick an option for an item, write its note, undo its draft, show or fold its context, turn to another part of a plan's text, send every draft as one message, leave the rest to the agent, or drop the drafts. */
export type InboxActions = {
  choose: (item: InboxItem, option: string) => void
  note: (item: InboxItem, text: string) => void
  undo: (item: InboxItem) => void
  toggle: (item: InboxItem) => void
  turn: (item: InboxItem, part: number) => void
  send: () => void
  yolo: () => void
  discard: () => void
  seen: (item: InboxItem) => void
}

/** One item as it is drawn: its element id, the draft, whether its context is unfolded, and the part of a plan's text shown then. */
type Shown = { item: InboxItem; id: string; draft: Draft | undefined; isOpen: boolean; part: number }

/** A question's context longer than this is folded to its first line. */
const FOLD_AFTER = 80

const LABEL: Record<InboxKind, { mark: string; tone: Tone; name: string }> = {
  question: { mark: '?', tone: 'warning', name: 'question' },
  approval: { mark: '◉', tone: 'warning', name: 'approval' },
  decision: { mark: '◆', tone: 'error', name: 'gate decision' },
  manual: { mark: '◆', tone: 'warning', name: 'manual review' },
  plan: { mark: '?', tone: 'warning', name: 'plan question' },
  ready: { mark: '▣', tone: 'warning', name: 'plan approval' },
  consent: { mark: '▣', tone: 'warning', name: 'your consent' },
  blocked: { mark: '!', tone: 'error', name: 'blocked gate' },
  handoff: { mark: '✓', tone: 'success', name: 'handed over' },
  done: { mark: '✓', tone: 'success', name: 'done under your grant' },
}

/** A short FNV-1a hash, so keys that read the same once cut still differ. */
function hash(text: string): string {
  let value = 0x811c9dc5

  for (let index = 0; index < text.length; index++) value = Math.imul(value ^ text.charCodeAt(index), 0x01000193)

  return (value >>> 0).toString(36)
}

export function slug(key: string): string {
  return `${key.replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 72)}-${hash(key)}`
}

/**
 * One element id per item. The engine refuses a whole tree that repeats a key, and two items can
 * share theirs (two findings of one rule in one file), so a repeat gets a number.
 */
export function elementIds(items: readonly InboxItem[]): string[] {
  return uniqueKeys(items.map(item => slug(item.key)))
}

function label(shorthand: string): string {
  return shorthand.charAt(0).toUpperCase() + shorthand.slice(1)
}

function contextBlock(elements: Elements, { item, id, isOpen, part }: Shown, actions: InboxActions) {
  const { Box, Text, Button } = elements

  if (item.approves !== undefined) return planBlock(elements, item.approves, { id, detail: item.detail, part: isOpen ? part : null }, { toggle: () => actions.toggle(item), turn: to => actions.turn(item, to) })

  const isLong = (item.kind === 'question' || item.kind === 'plan') && (item.detail.length > FOLD_AFTER || item.detail.includes('\n'))
  const isFolded = isLong && !isOpen

  return (
    <Box key={`context-${id}`} flexDirection="column" marginTop={1}>
      <Text dimColor wrap={isFolded ? 'truncate-end' : 'wrap'}>
        {isFolded ? (item.detail.split('\n')[0] ?? '') : item.detail}
      </Text>
      {isLong && (
        <Box>
          <Button key={`more-${id}`} plain label={isOpen ? 'Less' : 'More…'} onPress={() => actions.toggle(item)} />
        </Box>
      )}
    </Box>
  )
}

/** What the answer field asks for: an answer, a note to go with the choice, or a replacement of the note. */
function placeholderFor(draft: Draft | undefined): string {
  if (draft === undefined) return 'Answer in your own words…'

  return draft.note === '' ? 'Add a note…' : 'Replace the note…'
}

function itemBlock(elements: Elements, shown: Shown, actions: InboxActions) {
  const { Box, Text, Button, Input } = elements
  const { item, id, draft } = shown
  const isNotice = item.kind === 'done' || item.kind === 'handoff'
  const answer = draft === undefined ? undefined : draftText(draft)
  const look = LABEL[item.kind]
  const heading = [look.name, item.branch].filter(part => part !== null).join(' · ')

  return (
    <Box key={`item-${id}`} flexDirection="column" marginBottom={1}>
      <Box>
        <Text color={look.tone}>{`${look.mark} `}</Text>
        <Text dimColor>{heading}</Text>
      </Box>
      <Box flexDirection="column" paddingLeft={2}>
        <Text bold>{item.title}</Text>
        {item.detail !== '' && contextBlock(elements, shown, actions)}
        {answer !== undefined && (
          <Box flexWrap="wrap" columnGap={1} marginTop={1}>
            <Text color="success">{`→ ${answer}`}</Text>
            <Button key={`undo-${id}`} label="Undo" onPress={() => actions.undo(item)} />
          </Box>
        )}
        {item.shorthands.length > 0 && (
          <Box flexWrap="wrap" columnGap={1} marginTop={1}>
            {item.shorthands.map((shorthand, index) => (
              <Box key={`option-${id}-${index}`} flexShrink={0}>
                <Button
                  key={`short-${id}-${index}`}
                  label={label(shorthand)}
                  variant={draft?.choice === shorthand || draft?.picks?.includes(shorthand) === true ? 'primary' : undefined}
                  onPress={() => actions.choose(item, shorthand)}
                />
              </Box>
            ))}
          </Box>
        )}
        {isNotice ? (
          <Box marginTop={1}>
            <Button key={`seen-${id}`} label="Seen" onPress={() => actions.seen(item)} />
          </Box>
        ) : (
          <Box marginTop={1}>
            <Input
              key={`answer-${id}`}
              placeholder={placeholderFor(draft)}
              submitLabel="Keep"
              onSubmit={value => actions.note(item, value)}
            />
          </Box>
        )}
      </Box>
    </Box>
  )
}

function sendBar({ Box, Text, Button }: Elements, ready: number, waiting: number, yoloable: number, actions: InboxActions) {
  const status = ready === 0 ? `${waiting} waiting. Answers are sent together.` : `${ready} of ${waiting} answered`
  const send = ready === 0 ? 'Send answers' : `Send ${ready} answer${ready === 1 ? '' : 's'}`
  const rest = ready === 0 ? `all ${yoloable}` : `the other ${yoloable}`

  return (
    <Box key="send-bar" flexDirection="column">
      <Text color={ready > 0 ? 'success' : undefined} dimColor={ready === 0}>
        {status}
      </Text>
      <Box flexWrap="wrap" columnGap={1}>
        <Button key="send" label={send} onPress={actions.send} />
        {ready > 0 && <Button key="discard" label="Discard" onPress={actions.discard} />}
        {yoloable > 0 && <Button key="yolo" label={`Let the agent decide ${rest}`} onPress={actions.yolo} />}
      </Box>
    </Box>
  )
}

/**
 * The Needs you tab: everything waiting on the person, answered one by one and sent as one
 * message. The items scroll; the bar that sends them stays below.
 */
export function drawInbox(
  elements: Elements,
  items: readonly InboxItem[],
  drafts: readonly Draft[],
  { open, parts }: Unfolded,
  actions: InboxActions,
) {
  const { Box, Text } = elements
  const draftOf = (item: InboxItem) => drafts.find(draft => draft.key === item.key)
  const ready = items.filter(item => draftOf(item) !== undefined).length
  const yoloable = items.filter(item => isYoloable(item) && draftOf(item) === undefined).length
  const ids = elementIds(items)
  const shown = items.map((item, index) => ({
    item,
    id: ids[index] ?? slug(item.key),
    draft: draftOf(item),
    isOpen: open.includes(item.key),
    part: parts[item.key] ?? 0,
  }))

  if (items.length === 0) return <Text dimColor>Nothing needs you right now.</Text>

  return (
    <Box flexDirection="column">
      <Box key="items" flexDirection="column" overflowY="scroll">
        {sectioned(shown, one => one.item.kind).map(({ section, heading, entries }) => (
          <Box key={`section-${section}`} flexDirection="column">
            <Text underline>{`${heading} (${entries.length})`}</Text>
            {entries.map(one => itemBlock(elements, one, actions))}
          </Box>
        ))}
      </Box>
      {sendBar(elements, ready, items.length, yoloable, actions)}
    </Box>
  )
}
