import type { RenderElement } from 'claude-code'

import type { Shown } from './inbox-card'
import type { DrawnText } from './markdown'
import { revealed } from './plan-text'
import type { Stored } from './reading'
import type { Elements } from './shared'

/** What the buttons of the two views do: show the item in the other one. */
export type SourceActions = { source: (shown: Shown) => void }

/** Each text as it is stored, in plain text and kept by its id: the counterpart of `prepareTexts`, and the one place where the characters that draw as nothing are named. */
export function sourceTexts({ Text }: Elements, texts: readonly DrawnText[]): ReadonlyMap<string, RenderElement> {
  return new Map(texts.map(({ id, text }) => [id, <Text key={`stored-${id}`}>{revealed(text)}</Text>]))
}

/** The two views of an item's texts, drawn as Markdown or as they are stored, with the one that is shown marked; pressing that one changes nothing. */
export function viewSwitch({ Box, Button }: Elements, shown: Shown, isSource: boolean, actions: SourceActions) {
  const show = (wantsSource: boolean) => () => {
    if (wantsSource !== isSource) actions.source(shown)
  }

  return (
    <Box key={`view-${shown.id}`} columnGap={1} flexShrink={0}>
      <Button key={`rendered-${shown.id}`} label="Rendered" variant={isSource ? undefined : 'primary'} onPress={show(false)} />
      <Button key={`source-${shown.id}`} label="Source" variant={isSource ? 'primary' : undefined} onPress={show(true)} />
    </Box>
  )
}

/** The button of the hint line whose key switches the view. */
export function viewHint({ Button }: Elements, shown: Shown, isSource: boolean, actions: SourceActions) {
  return <Button key="hint-source" plain dimColor hotkey="v" label={isSource ? 'rendered' : 'source'} onPress={() => actions.source(shown)} />
}

/** What the row under the head of an item says: which view is shown, and for a plan what is known of its stored text. */
export type ViewLook = { isSource: boolean; stored: Stored | null }

/** The row of the two views, with what is known of a plan's stored text beside it: in red when an approval is not for the text that is shown. */
export function viewRow(elements: Elements, shown: Shown, { isSource, stored }: ViewLook, actions: SourceActions) {
  const { Box, Text } = elements

  return (
    <Box key={`views-${shown.id}`} flexWrap="wrap" columnGap={2} marginTop={1}>
      {viewSwitch(elements, shown, isSource, actions)}
      {stored !== null && <Text dimColor={stored.isApproved} color={stored.isApproved ? undefined : 'error'}>{stored.line}</Text>}
    </Box>
  )
}
