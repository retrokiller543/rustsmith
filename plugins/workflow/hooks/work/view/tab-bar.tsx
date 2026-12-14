import type { RenderChildren, RenderElement } from 'claude-code'

import { TAB_NAMES, type WaitingCount } from '../pane-titles'
import { goalOf, type Place, type Seat, type Tab, TABS, type ViewKey } from '../panes'
import { fit } from './cells'
import type { Elements } from './shared'

/** The key of each tab, none of which another control of the pane takes. */
const TAB_KEYS: Readonly<Record<Tab, string>> = { work: 'o', inbox: 'i', tasks: 't', review: 'r' }

/** What `w` is called by where it goes, and `f`, which opens the Workbench too. */
const LABELS: Readonly<Record<ViewKey, Readonly<Record<Seat, string>>>> = {
  f: { dock: 'dock', reader: 'read', workbench: 'full view' },
  w: { dock: 'dock', reader: 'read', workbench: 'workbench' },
}

/** What the tab bar is drawn from: the tab that is shown, how many things wait in each, and whether the pane has the keyboard. */
export type TabBarView = { tab: Tab; counts: Readonly<Record<Tab, WaitingCount>>; hasKeyboard: boolean; title: RenderElement }

/** The keys of the full views: the place they are pressed in, whether the pane has the keyboard, and what a press does, which the press has to wait for: the engine gives the whole window only to an open made before the press is over. */
export type ViewKeys = { place: Place; hasKeyboard: boolean; go: (key: ViewKey) => Promise<void> }

/** The name of a tab with its count, when there is one; a count that could not be read is a `?`. */
function labelOf(tab: Tab, count: WaitingCount): string {
  const name = TAB_NAMES[tab]

  if (count === 'unreadable') return `${name} ?`

  return count === null || count === 0 ? name : `${name} ${count}`
}

/** The name of the attached work, or why it could not be read, in one row cut to `columns`; `isProblem` draws it as an error. */
export function titleRow({ Box, Text }: Elements, text: string, columns: number, isProblem = false) {
  return (
    <Box key="work-title">
      <Text bold={!isProblem} color={isProblem ? 'error' : undefined}>{fit(text, columns)}</Text>
    </Box>
  )
}

/** The tabs of the pane, the one that is shown bold, each a button, and directly under them the name of the attached work; their keys work only while the pane has the keyboard. */
export function tabBar({ Box, Text, Button }: Elements, { tab, counts, hasKeyboard, title }: TabBarView, show: (tab: Tab) => Promise<void>) {
  return (
    <Box key="tabs" flexDirection="column" marginBottom={1}>
      <Box key="tab-row" flexWrap="wrap" columnGap={2}>
        {TABS.map(one => {
          const label = labelOf(one, counts[one])

          return (
            <Button key={`tab-${one}`} plain hotkey={hasKeyboard ? TAB_KEYS[one] : undefined} label={label} onPress={() => show(one)}>
              <Text bold={one === tab} color={one === tab ? 'claude' : undefined} dimColor={one !== tab}>{label}</Text>
            </Button>
          )
        })}
      </Box>
      {title}
    </Box>
  )
}

/** The row of keys under what scrolls. */
export function hintRow({ Box }: Elements, hints: RenderChildren) {
  return <Box key="hints" flexWrap="wrap" columnGap={2}>{hints}</Box>
}

/** The buttons of `f` and `w`, since a key only presses a button and a press counts as asking for a full view, and in a full view the hint that Escape leaves it. */
export function viewHints({ Text, Button }: Elements, { place, go }: ViewKeys): RenderElement[] {
  const button = (key: ViewKey) => <Button key={`hint-${key}`} plain dimColor hotkey={key} label={LABELS[key][goalOf(key, place)]} onPress={() => go(key)} />

  return [button('f'), button('w'), ...(place.seat === 'dock' ? [] : [<Text key="hint-leave" dimColor>esc: leave</Text>])]
}

/** A view whose content has no controls of its own below it: the tab bar, which a full view has none of, the content, which scrolls between the two, and the keys. */
export function drawTab(elements: Elements, bar: RenderElement | null, content: RenderElement, keys: ViewKeys) {
  const { Box } = elements

  return (
    <Box flexDirection="column">
      {bar}
      <Box key="content" flexDirection="column" overflowY="scroll">
        {content}
      </Box>
      {keys.hasKeyboard && hintRow(elements, viewHints(elements, keys))}
    </Box>
  )
}

/** A view that could not be drawn: why, in place of what it holds, so that the tabs and the full views stay in reach. */
export function drawFailed(elements: Elements, bar: RenderElement | null, problem: string, keys: ViewKeys) {
  const { Text } = elements

  return drawTab(elements, bar, <Text color="error">{problem}</Text>, keys)
}
