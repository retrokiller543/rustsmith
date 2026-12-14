import type { Run } from '../state'
import { cellsOf, fitted } from './cells'
import { type Elements, RUN_TONE, age } from './shared'
import { shownLine } from './plan-text'
import type { Part } from './work-plan'

/** How many cells a text that may wrap, such as a path in a note or a message of the forge, is cut at: far past any pane. */
export const LONG_CELLS = 500

/** A text as one drawn line of at most `columns` cells. */
export function fit(text: string, columns: number): string {
  return fitted(shownLine(text), Math.max(1, columns))
}

/** The words of parts as they stand in a line, one space between. */
function wordsOf(parts: readonly Part[]): string {
  return parts.map(part => part.text).join(' ')
}

/** Parts in their colours, wrapped to the lines of the pane rather than cut, `indent` cells in. */
export function partsLine({ Box, Text }: Elements, key: string, parts: readonly Part[], indent: number, isDim: boolean) {
  return (
    <Box key={key} flexWrap="wrap" columnGap={1} paddingLeft={indent}>
      {parts.map((part, at) => (
        <Text key={`${key}-${at}`} color={isDim ? undefined : (part.tone ?? undefined)} dimColor={isDim || part.tone === null}>
          {part.text}
        </Text>
      ))}
    </Box>
  )
}

/** One line of a tree or list: a lead, a label and, at the right, the parts when they fit on the same line; otherwise the label alone, cut to what the lead leaves of the pane, and the parts under it. The lead is drawn as it is, with its spaces. */
export function labelRow(elements: Elements, row: { key: string; lead: string; label: string; parts: readonly Part[]; isBold: boolean; isDim: boolean }, columns: number) {
  const { Box, Text } = elements
  const { key, lead, label, parts, isBold, isDim } = row
  const words = wordsOf(parts)
  const isRoomy = cellsOf(lead) + cellsOf(shownLine(label)) + 1 + cellsOf(words) <= columns
  const room = columns - cellsOf(lead)

  if (parts.length === 0 || !isRoomy) {
    return (
      <Box key={key} flexDirection="column">
        <Text bold={isBold} dimColor={isDim}>{fitted(`${lead}${fit(label, room)}`, columns)}</Text>
        {parts.length > 0 && partsLine(elements, `${key}-parts`, parts, Math.min(cellsOf(lead), Math.max(0, columns - 8)), isDim)}
      </Box>
    )
  }

  return (
    <Box key={key} justifyContent="space-between">
      <Text bold={isBold} dimColor={isDim}>{`${lead}${shownLine(label)}`}</Text>
      {partsLine(elements, `${key}-parts`, parts, 0, isDim)}
    </Box>
  )
}

/** One agent: its tier, label, what it does now and how long ago it started, in the colour of its status. */
export function runLine({ Text }: Elements, key: string, run: Run, columns: number, isDim: boolean) {
  const doing = run.status === 'running' ? (run.lastTool ?? 'starting') : run.status

  return (
    <Text key={key} color={isDim ? undefined : RUN_TONE[run.status]} dimColor={isDim || run.status !== 'running'}>
      {fit(`⚙ ${run.tier} · ${run.label} · ${doing} · ${age(run.startedAt)}`, columns)}
    </Text>
  )
}
