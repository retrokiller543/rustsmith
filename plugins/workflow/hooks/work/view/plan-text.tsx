import type { ReadyPlan } from '../items/model'
import type { Elements } from './shared'

/** What the plan's buttons do: show or fold its text, or turn to another part of it. */
type PlanActions = { toggle: () => void; turn: (part: number) => void }

/** How a finished draft is drawn: its element id, the summary above its text, and the part of the text shown, null while it is folded. */
type PlanView = { id: string; detail: string; part: number | null }

/** How long one part of a plan's text may be: the engine refuses a drawing of more than 100,000 characters, and the tab draws other items too. */
const PART_LENGTH = 20_000
const UNSEEN = /[\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u{10EEEE}]/gu
const HIGH_SURROGATE = /[\uD800-\uDBFF]/

/** A text with every character that draws as nothing, or changes how the rest is drawn, spelled out as `⟨U+202E⟩`, and so is U+10EEEE, over which the engine refuses a whole pane; line breaks and tabs stay, and `\r\n` is one line break. */
export function revealed(text: string): string {
  return text.replaceAll('\r\n', '\n').replace(UNSEEN, char => (char === '\n' || char === '\t' ? char : `⟨U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}⟩`))
}

/** A text in parts short enough to draw, which joined are the whole text; cut after a line break where there is one. */
export function partsOf(text: string): string[] {
  const parts: string[] = []
  let rest = text

  while (rest.length > PART_LENGTH) {
    const line = rest.lastIndexOf('\n', PART_LENGTH - 1) + 1
    const cut = line > 0 ? line : PART_LENGTH - (HIGH_SURROGATE.test(rest.charAt(PART_LENGTH - 1)) ? 1 : 0)

    parts.push(rest.slice(0, cut))
    rest = rest.slice(cut)
  }

  return [...parts, rest]
}

/** A finished draft in Needs you: its summary, and unfolded the exact text the person approves, read from the mod's store and not from the file, which may have changed since. */
export function planBlock({ Box, Text, Button }: Elements, plan: ReadyPlan, { id, detail, part }: PlanView, { toggle, turn }: PlanActions) {
  const parts = partsOf(revealed(plan.text))
  const at = Math.min(part ?? 0, parts.length - 1)
  const place = parts.length === 1 ? '' : `, part ${at + 1} of ${parts.length}`

  return (
    <Box key={`context-${id}`} flexDirection="column" marginTop={1}>
      <Text dimColor>{detail}</Text>
      <Text>{part === null ? 'More… shows the exact text you approve.' : `This is the exact text you approve${place}:`}</Text>
      {part !== null && <Text dimColor>{parts[at] ?? ''}</Text>}
      <Box columnGap={1}>
        <Button key={`more-${id}`} plain label={part === null ? 'More…' : 'Less'} onPress={toggle} />
        {part !== null && at > 0 && <Button key={`back-${id}`} plain label="Back" onPress={() => turn(at - 1)} />}
        {part !== null && at < parts.length - 1 && <Button key={`next-${id}`} plain label="Next" onPress={() => turn(at + 1)} />}
      </Box>
    </Box>
  )
}
