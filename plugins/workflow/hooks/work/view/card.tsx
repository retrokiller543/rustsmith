import type { RenderChildren, RenderElement } from 'claude-code'

import type { Option } from '../../../types'
import { baseName } from '../base-name'
import { locationOf } from '../gate/model'
import { capitalised } from '../one-line'
import { isInside } from '../state'
import { collapsePath } from '../tasks/plan-path'
import { isWebAddress } from '../watch/clean'
import { cellsOf, fitted } from './cells'
import { revealed } from './plan-text'
import { type Elements, type Tone } from './shared'

const RULE = '─'
const BAR = '━'
const MAX_HREF = 2048
const MAX_START_LINE = 1_000_000_000
/** The cells a button adds around its label. */
export const BUTTON_CHROME = '[  ]'.length
const BLANK_LABEL = '–'
const BAR_TONES = ['success', 'error', 'warning'] as const

/** The colours of cards and chips: those of states, and one that only a plan waiting for approval has. */
export type CardTone = Tone | 'planMode'

/** The facts a card is drawn from: the element id its key comes from, the colour of its state, and whether it holds the focus. */
export type CardLook = { id: string; tone: CardTone; isFocused: boolean }

/** The options of one choice as they are drawn: the element id its keys come from, the labels picked so far, whether its item holds the focus, which is when the digits press it, the columns a row of buttons has, and the drawn detail of each option that has one, by its index. */
export type Choices = { id: string; options: readonly Option[]; picked: readonly string[]; isFocused: boolean; columns: number; details: ReadonlyMap<number, RenderElement> }

/** What a link draws and where it goes: the text, and a path or URL that is null when there is none. */
export type LinkTarget = { label: string; target: string | null }

/** A place in a file of a worktree, its path absolute or taken inside the worktree. */
export type Place = { worktree: string; file: string; line: number | null }

/** How many lines of a bar each state gets: `ok`, `error` and `warning`, in that order, drawn in success, error and warning. */
export type Split = { ok: number; error: number; warning: number }

/** The source of a code block, with the file it comes from. A diff is drawn as hunks; any other source is numbered from `startLine`. */
export type CodeSource = { source: string; path: string } & ({ format: 'diff' } | { format: 'source'; startLine: number })

/** A count or size as a whole number of at least `least`; `least` when it is not a finite number, so that no figure can break a drawing. */
function whole(figure: number, least: number): number {
  return Number.isFinite(figure) ? Math.max(least, Math.floor(figure)) : least
}

/** A bordered box in the colour of its state; the border is bold while its item holds the focus. */
export function card({ Box }: Elements, { id, tone, isFocused }: CardLook, children: RenderChildren) {
  return (
    <Box key={`card-${id}`} flexDirection="column" borderStyle={isFocused ? 'bold' : 'round'} borderColor={tone} paddingX={1}>
      {children}
    </Box>
  )
}

/** A short word on a coloured ground, such as the kind of an item. */
export function chip({ Text }: Elements, label: string, tone: CardTone) {
  return (
    <Text color={tone} bold inverse>
      {` ${revealed(label)} `}
    </Text>
  )
}

/** A dim heading with a rule that runs to the edge of `columns`; without room for the rule, the heading alone is drawn, cut to the pane. */
export function sectionRule({ Text }: Elements, heading: string, columns: number) {
  const width = whole(columns, 1)
  const start = `${revealed(heading)} `

  if (cellsOf(start) >= width) return <Text dimColor>{fitted(revealed(heading), width)}</Text>

  return <Text dimColor>{`${start}${RULE.repeat(width - cellsOf(start))}`}</Text>
}

/** An option's label as it is drawn, with a capital; the option itself keeps the words that are sent. */
export function shownLabel({ label }: Option): string {
  return capitalised(revealed(label))
}

/** One button per option, the digits `1` to `9` on them only while the item holds the focus. The recommended option is primary until another is picked; a picked one is primary. An option with a detail, or whose button is wider than `columns`, is listed under the buttons with its whole label. */
export function choiceButtons({ Box, Text, Button }: Elements, { id, options, picked, isFocused, columns, details }: Choices, press: (option: Option) => void) {
  const isPicking = picked.length > 0
  const variantOf = (option: Option) => (isPicking ? picked.includes(option.label) : option.isRecommended) ? 'primary' : undefined
  const hasDigit = (index: number) => isFocused && index < 9
  const labels = options.map((option, index) => (hasDigit(index) ? `${index + 1} ${shownLabel(option)}` : shownLabel(option)))

  return (
    <Box key={`choices-${id}`} flexDirection="column">
      <Box flexWrap="wrap" columnGap={1}>
        {options.map((option, index) => (
          <Box key={`choice-box-${id}-${index}`} flexShrink={0}>
            <Button
              key={`choice-${id}-${index}`}
              label={labels[index]}
              variant={variantOf(option)}
              hotkey={hasDigit(index) ? String(index + 1) : undefined}
              onPress={() => press(option)}
            />
          </Box>
        ))}
      </Box>
      {options.map((option, index) => {
        const isCut = cellsOf(labels[index] ?? '') + BUTTON_CHROME > columns
        const detail = details.get(index)

        if (detail === undefined && !isCut) return null

        return (
          <Box key={`detail-${id}-${index}`} flexDirection="column">
            <Text dimColor>{`${index + 1} ${shownLabel(option)}`}</Text>
            {detail}
          </Box>
        )
      })}
    </Box>
  )
}

/** The engine's own progress bar. The label is never blank, and a value or maximum that is no number, or a maximum of zero or less, leaves the bar running without an end and without a figure. */
export function progressBar({ Progress }: Elements, label: string, value: number, max: number) {
  const shown = revealed(label).trim() || BLANK_LABEL
  const isKnown = Number.isFinite(value) && Number.isFinite(max) && max > 0

  return isKnown ? <Progress label={shown} value={value} max={max} valueText={`${value}/${max}`} /> : <Progress label={shown} />
}

/** The widths of the parts of a bar `width` cells wide, in proportion to the counts: every state that has a count gets a cell, and the rest goes by the largest remainders. */
function barWidths(counts: readonly number[], width: number): number[] {
  const total = counts.reduce((sum, count) => sum + count, 0)
  const widths = counts.map(count => (count === 0 ? 0 : Math.max(1, Math.floor((count * width) / total))))
  const order = counts
    .map((count, index) => ({ index, rest: (count * width) % total }))
    .filter(({ index }) => counts[index]! > 0)
    .sort((a, b) => b.rest - a.rest)
  let spare = width - widths.reduce((sum, each) => sum + each, 0)

  for (let turn = 0; spare !== 0 && order.length > 0; turn += 1) {
    const target = spare > 0 ? order[turn % order.length]! : [...order].reverse().find(({ index }) => widths[index]! > 1)

    if (target === undefined) break

    widths[target.index]! += Math.sign(spare)
    spare -= Math.sign(spare)
  }

  return widths
}

/** A line of `━` `width` cells wide split in success, error and warning by the counts; a dim `─` line when all are zero. */
export function splitBar({ Box, Text }: Elements, split: Split, width: number) {
  const counts = [split.ok, split.error, split.warning].map(count => whole(count, 0))
  const isEmpty = counts.every(count => count === 0)
  const cells = whole(width, 1)
  const widths = isEmpty ? [] : barWidths(counts, Math.max(cells, counts.filter(count => count > 0).length))

  if (isEmpty) return <Text dimColor>{RULE.repeat(cells)}</Text>

  return (
    <Box>
      {widths.map((part, index) => (part === 0 ? null : <Text key={`split-${index}`} color={BAR_TONES[index]}>{BAR.repeat(part)}</Text>))}
    </Box>
  )
}

/** Code with its lines numbered, from the highest number the engine takes when `startLine` is past it, or a diff drawn as hunks. */
export function codeBlock({ Code }: Elements, code: CodeSource) {
  const shown = { source: revealed(code.source), path: revealed(code.path) }

  switch (code.format) {
    case 'diff':
      return <Code {...shown} format="diff" />
    case 'source':
      return <Code {...shown} startLine={Math.min(MAX_START_LINE, whole(code.startLine, 1))} />
  }
}

/** A link to `href` with the label, or with its address when the label is blank; the label as plain text when `href` is null or longer than the engine takes. */
function linkTo({ Link, Text }: Elements, { label }: LinkTarget, href: string | null) {
  const shown = revealed(label)

  return href === null || href.length > MAX_HREF ? <Text>{shown}</Text> : <Link href={href} label={shown.trim() === '' ? undefined : shown} />
}

/** The `file://` address of an absolute path, each segment percent-encoded; null for another path, and for one that cannot be encoded, such as a lone surrogate. */
function fileHref(target: string | null): string | null {
  if (target === null || !target.startsWith('/')) return null

  try {
    return `file://${target.split('/').map(encodeURIComponent).join('/')}`
  } catch {
    return null
  }
}

/** A place in a file as a link to `file://` and the absolute path; plain text when the path is missing or not absolute. */
export function fileLink(elements: Elements, link: LinkTarget) {
  return linkTo(elements, link, fileHref(link.target))
}

/** A place in a worktree as a link named after its file. An agent wrote the path, so one that leads out of the worktree is no link: it is plain text, with the whole path it leads to. */
export function placeLink(elements: Elements, { worktree, file, line }: Place) {
  const path = collapsePath(file.startsWith('/') ? file : `${worktree}/${file}`)
  const isLinked = isInside(path, collapsePath(worktree))

  return fileLink(elements, { label: locationOf({ file: path, line }, isLinked ? baseName : undefined) ?? '', target: isLinked ? path : null })
}

/** The address of an `http` or `https` URL as the engine measures it, percent-encoded; null when there is none or it does not parse. */
function hrefOf(target: string | null): string | null {
  if (target === null || !isWebAddress(target)) return null

  try {
    return new URL(target).href
  } catch {
    return null
  }
}

/** A pull request as a link to its `http` or `https` address; plain text when there is none. */
export function pullLink(elements: Elements, link: LinkTarget) {
  return linkTo(elements, link, hrefOf(link.target))
}
