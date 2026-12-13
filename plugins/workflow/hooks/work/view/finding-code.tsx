import type { RenderElement } from 'claude-code'

import { type Excerpt, MAX_PATH_CHARACTERS } from '../findings/excerpt'
import type { InboxItem } from '../inbox/collect'
import { codeBlock } from './card'
import { locationOf } from '../gate/model'
import { shownLine } from './plan-text'
import type { Elements } from './shared'

const STALE_NOTE = 'the review is stale: the lines may have moved'
const LONG_FIX_NOTE = 'The fix of the review was too long to show.'

/** The id a finding's drawn code is kept under among an open item's texts. */
export function codeId(id: string): string {
  return `code-${id}`
}

/** The caption above a finding's code: what it is, and that a stale review may point at lines that moved. */
function caption({ Text }: Elements, label: string, isStale: boolean) {
  return <Text dimColor>{shownLine(isStale ? `${label} (${STALE_NOTE})` : label)}</Text>
}

/**
 * The code of a finding as the card shows it: the review's fix as a diff, which is code and so
 * drawn as it is stored, or else the lines around its place from `excerpt`, or why there are none.
 * When the fix was too long it says so, with the lines around the place when there are any. Null when the item has no fix, no long one, and no place with a line.
 */
export function findingCode(elements: Elements, { fix, isFixLong, place, isStale }: Pick<InboxItem, 'fix' | 'isFixLong' | 'place' | 'isStale'>, excerpt: Excerpt | null): RenderElement | null {
  const { Box, Text } = elements
  const isNamed = place !== null && place.file.length <= MAX_PATH_CHARACTERS
  const path = isNamed ? place.file : 'fix'

  if (fix !== '') {
    return (
      <Box flexDirection="column" marginTop={1}>
        {caption(elements, 'Suggested fix', isStale)}
        {codeBlock(elements, { source: fix, path, format: 'diff' })}
      </Box>
    )
  }

  const note = isFixLong ? <Text dimColor>{LONG_FIX_NOTE}</Text> : null

  if (place === null || excerpt === null) return note === null ? null : <Box flexDirection="column" marginTop={1}>{note}</Box>

  const label = isNamed ? (locationOf(place) ?? path) : 'the finding'

  return (
    <Box flexDirection="column" marginTop={1}>
      {caption(elements, label, isStale)}
      {excerpt.kind === 'lines' ? codeBlock(elements, { source: excerpt.text, path, format: 'source', startLine: excerpt.start }) : <Text color="warning">{shownLine(`No code shown: ${excerpt.reason}`)}</Text>}
      {note}
    </Box>
  )
}
