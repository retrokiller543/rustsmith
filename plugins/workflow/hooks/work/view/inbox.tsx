import type { InboxItem, InboxKind } from '../inbox'
import type { Elements, Tone } from './shared'

/** What the tab's controls do with an item. */
export type InboxActions = { answer: (item: InboxItem, answer: string) => void; dismiss: (item: InboxItem) => void }

const LABEL: Record<InboxKind, { mark: string; tone: Tone; name: string }> = {
  question: { mark: '?', tone: 'warning', name: 'question' },
  approval: { mark: '◉', tone: 'warning', name: 'approval' },
  decision: { mark: '◆', tone: 'error', name: 'gate decision' },
  manual: { mark: '◆', tone: 'warning', name: 'manual review' },
  plan: { mark: '?', tone: 'warning', name: 'plan question' },
}

function slug(key: string): string {
  return key.replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 80)
}

function itemBlock({ Box, Text, Button, Input }: Elements, item: InboxItem, actions: InboxActions) {
  const look = LABEL[item.kind]
  const id = slug(item.key)
  const heading = [look.name, item.branch].filter(part => part !== null).join(' · ')

  return (
    <Box key={`item-${id}`} flexDirection="column" marginBottom={1}>
      <Box>
        <Text color={look.tone}>{`${look.mark} `}</Text>
        <Text dimColor>{heading}</Text>
      </Box>
      <Text bold>{`  ${item.title}`}</Text>
      {item.detail !== '' && <Text dimColor>{`  ${item.detail}`}</Text>}
      {item.options.length > 0 && (
        <Box>
          {item.options.map((option, index) => (
            <Button key={`option-${id}-${index}`} label={option} onPress={() => actions.answer(item, option)} />
          ))}
        </Box>
      )}
      <Input key={`answer-${id}`} placeholder="Answer…" submitLabel="Send" onSubmit={value => actions.answer(item, value)} />
      {item.questionId !== null && <Button key={`dismiss-${id}`} label="Dismiss" onPress={() => actions.dismiss(item)} />}
    </Box>
  )
}

/** The Needs you tab: every question, decision and approval waiting on the person, each answerable in place. */
export function drawInbox(elements: Elements, items: readonly InboxItem[], actions: InboxActions) {
  const { Box, Text } = elements

  return (
    <Box flexDirection="column">
      {items.length === 0 && <Text dimColor>Nothing needs you right now.</Text>}
      {items.map(item => itemBlock(elements, item, actions))}
    </Box>
  )
}
