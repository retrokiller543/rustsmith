import type { ReadyPlan } from '../items/model'
import { type Part, type Shown, detailTexts } from './inbox-card'
import type { DrawnText } from './markdown'
import { headingsOf, lineCount, sectionsOf } from './plan-text'
import { plural } from './shared'

/** How many headings an outline lists and goes to. */
const MAX_HEADINGS = 40

/** How much of a digest is shown. */
const SHOWN_DIGEST = 7

/** A heading of an outline: its words, the part it is in and the key of the box drawn from it on. */
export type Goal = { title: string; part: number; key: string }

/** What says whether a plan's stored text is the one an approval is about: one line, and whether it is. */
export type Stored = { line: string; isApproved: boolean }

/** The open item as the Reader shows it: the part of its text in boxes, each with its key and the id of its text, the outline with how many headings it leaves out, whether the texts are shown as they are stored, and for a plan what is known of its stored text. */
export type Reading = { boxes: readonly { key: string; text: string }[]; outline: readonly Goal[]; left: number; isSource: boolean; stored: Stored | null }

/** The stored text of a plan in one line. `digest` is the one of the text that is shown: an approval is kept under the digest of the plan, so it is for this text only while the two are the same. */
export function storedText({ text, digest: approved }: ReadyPlan, digest: string): Stored {
  const isApproved = digest === approved
  const verdict = isApproved ? 'approved = stored' : `an approval is for another text, sha ${approved.slice(0, SHOWN_DIGEST)}`

  return { line: `stored text · sha ${digest.slice(0, SHOWN_DIGEST)} · ${plural(lineCount(text), 'line')} · ${verdict}`, isApproved }
}

/** The open item as the Reader shows it, with the texts to draw for it: a plan's part in a box from each heading of its outline on, any other text in one, and the details of the options. As Source a box leaves the line break out that the next box makes. */
export function readingOf(shown: Shown, part: Part | null, { columns, isSource, stored }: { columns: number; isSource: boolean; stored: Stored | null }): { reading: Reading; texts: DrawnText[] } {
  const { item, id } = shown
  const headings = item.approves === undefined ? [] : headingsOf(item.body)
  const listed = headings.slice(0, MAX_HEADINGS)
  const keyOf = (heading: number | null) => `at-${id}-${heading ?? 'start'}`
  const sections = part === null ? [] : sectionsOf(part.text, part.start, listed)
  const bodies = sections.map(({ text }, index) => ({ id: `body-${id}-${index}`, text: isSource && index < sections.length - 1 ? text.replace(/\r?\n$/, '') : text, columns }))

  return {
    reading: {
      boxes: sections.map(({ heading }, index) => ({ key: keyOf(heading), text: `body-${id}-${index}` })),
      outline: listed.map(({ title, part: at }, index) => ({ title, part: at, key: keyOf(index) })),
      left: headings.length - listed.length,
      isSource,
      stored,
    },
    texts: [...bodies, ...detailTexts(shown, columns)],
  }
}
