import type { Draft } from '../../../types'
import type { InboxItem, InboxKind } from '../inbox/collect'
import { isYoloable } from '../inbox/yolo'
import type { Elements, Tone } from './shared'

/** What the tab's controls do: draft an answer to an item, send every draft as one message, leave the rest to the agent, or drop the drafts. */
export type InboxActions = {
  draft: (item: InboxItem, answer: string) => void
  send: () => void
  yolo: () => void
  discard: () => void
}

const LABEL: Record<InboxKind, { mark: string; tone: Tone; name: string }> = {
  question: { mark: '?', tone: 'warning', name: 'question' },
  approval: { mark: '◉', tone: 'warning', name: 'approval' },
  decision: { mark: '◆', tone: 'error', name: 'gate decision' },
  manual: { mark: '◆', tone: 'warning', name: 'manual review' },
  plan: { mark: '?', tone: 'warning', name: 'plan question' },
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
function elementIds(items: readonly InboxItem[]): string[] {
  const seen = new Map<string, number>()

  return items.map(item => {
    const id = slug(item.key)
    const count = (seen.get(id) ?? 0) + 1

    seen.set(id, count)

    return count === 1 ? id : `${id}-${count}`
  })
}

function label(shorthand: string): string {
  return shorthand.charAt(0).toUpperCase() + shorthand.slice(1)
}

function itemBlock({ Box, Text, Button, Input }: Elements, item: InboxItem, id: string, answer: string | undefined, actions: InboxActions) {
  const look = LABEL[item.kind]
  const heading = [look.name, item.branch].filter(part => part !== null).join(' · ')

  return (
    <Box key={`item-${id}`} flexDirection="column" marginBottom={1}>
      <Box>
        <Text color={look.tone}>{`${look.mark} `}</Text>
        <Text dimColor>{heading}</Text>
      </Box>
      <Text bold>{`  ${item.title}`}</Text>
      {item.detail !== '' && <Text dimColor>{`  ${item.detail}`}</Text>}
      {answer !== undefined && (
        <Box>
          <Text color="success">{`  → ${answer}`}</Text>
          <Button key={`undo-${id}`} label="Undo" onPress={() => actions.draft(item, '')} />
        </Box>
      )}
      {item.shorthands.length > 0 && (
        <Box>
          {item.shorthands.map((shorthand, index) => (
            <Button key={`short-${id}-${index}`} label={label(shorthand)} onPress={() => actions.draft(item, shorthand)} />
          ))}
        </Box>
      )}
      <Input
        key={`answer-${id}`}
        placeholder={answer === undefined ? 'Answer in your own words…' : 'Replace the answer…'}
        submitLabel="Keep"
        onSubmit={value => actions.draft(item, value)}
      />
    </Box>
  )
}

function sendBar({ Box, Text, Button }: Elements, ready: number, waiting: number, yoloable: number, actions: InboxActions) {
  const status = ready === 0 ? `${waiting} waiting. Answers are kept here until you send them together.` : `${ready} of ${waiting} answered`

  return (
    <Box key="send-bar" flexDirection="column" marginBottom={1}>
      <Text bold={ready > 0} color={ready > 0 ? 'success' : undefined} dimColor={ready === 0}>
        {status}
      </Text>
      <Box>
        {ready > 0 && <Button key="send" label={`Send ${ready} answer${ready === 1 ? '' : 's'}`} onPress={actions.send} />}
        {yoloable > 0 && <Button key="yolo" label={`YOLO: let the agent decide ${yoloable}`} onPress={actions.yolo} />}
        {ready > 0 && <Button key="discard" label="Discard" onPress={actions.discard} />}
      </Box>
    </Box>
  )
}

/** The Needs you tab: everything waiting on the person, answered one by one and sent as one message. */
export function drawInbox(elements: Elements, items: readonly InboxItem[], drafts: readonly Draft[], actions: InboxActions) {
  const { Box, Text } = elements
  const answerOf = (item: InboxItem) => drafts.find(draft => draft.key === item.key)?.answer
  const ready = items.filter(item => answerOf(item) !== undefined).length
  const yoloable = items.filter(item => isYoloable(item) && answerOf(item) === undefined).length
  const ids = elementIds(items)

  return (
    <Box flexDirection="column">
      {items.length === 0 && <Text dimColor>Nothing needs you right now.</Text>}
      {items.length > 0 && sendBar(elements, ready, items.length, yoloable, actions)}
      {items.map((item, index) => itemBlock(elements, item, ids[index] ?? slug(item.key), answerOf(item), actions))}
    </Box>
  )
}
