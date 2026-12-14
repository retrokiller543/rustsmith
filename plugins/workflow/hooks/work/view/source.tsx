import type { RenderElement } from 'claude-code'

import type { Shown } from './inbox-card'
import type { DrawnText } from './markdown'
import { revealed } from './plan-text'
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
