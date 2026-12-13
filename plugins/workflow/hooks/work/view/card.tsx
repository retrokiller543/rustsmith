import type { RenderChildren } from 'claude-code'

import type { Option } from '../../../types'
import { type Elements, type Tone } from './shared'

const RULE = '─'
const BAR = '━'
const MAX_HREF = 2048
const URL_START = /^https?:\/\//i
const BAR_TONES = ['success', 'error', 'warning'] as const

/** The facts a card is drawn from: the element id its key comes from, the colour of its state, and whether it holds the focus. */
export type CardLook = { id: string; tone: Tone; isFocused: boolean }

/** The options of one choice as they are drawn: the element id its keys come from, the labels picked so far, and whether its item holds the focus, which is when the digits press it. */
export type Choices = { id: string; options: readonly Option[]; picked: readonly string[]; isFocused: boolean }

/** What a link draws and where it goes: the text, and a path or URL that is null when there is none. */
export type LinkTarget = { label: string; target: string | null }

/** How many lines of a bar each state gets: `ok`, `error` and `warning`, in that order, drawn in success, error and warning. */
export type Split = { ok: number; error: number; warning: number }

/** The source of a code block, with the file it comes from. A diff is drawn as hunks; any other source is numbered from `startLine`. */
export type CodeSource = { source: string; path: string; startLine: number; isDiff: boolean }

/** A bordered box in the colour of its state; the border is bold while its item holds the focus. */
export function card({ Box }: Elements, { id, tone, isFocused }: CardLook, children: RenderChildren) {
  return (
    <Box key={`card-${id}`} flexDirection="column" borderStyle={isFocused ? 'bold' : 'round'} borderColor={tone} paddingX={1}>
      {children}
    </Box>
  )
}

/** A short word on a coloured ground, such as the kind of an item. */
export function chip({ Text }: Elements, label: string, tone: Tone) {
  return (
    <Text color={tone} bold inverse>
      {` ${label} `}
    </Text>
  )
}

/** A dim heading with a rule that runs to the edge of `columns`. */
export function sectionRule({ Text }: Elements, heading: string, columns: number) {
  const start = `${heading} `

  return <Text dimColor>{`${start}${RULE.repeat(Math.max(1, columns - [...start].length))}`}</Text>
}

/** One button per option, the digits `1` to `9` on them only while the item holds the focus. The recommended option is primary until another is picked; a picked one is primary. Options that carry a detail are listed under the buttons. */
export function choiceButtons({ Box, Text, Button }: Elements, { id, options, picked, isFocused }: Choices, press: (option: Option) => void) {
  const isPicking = picked.length > 0
  const variantOf = (option: Option) => (isPicking ? picked.includes(option.label) : option.isRecommended) ? 'primary' : undefined

  return (
    <Box key={`choices-${id}`} flexDirection="column">
      <Box flexWrap="wrap" columnGap={1}>
        {options.map((option, index) => (
          <Box key={`choice-box-${id}-${index}`} flexShrink={0}>
            <Button
              key={`choice-${id}-${index}`}
              label={option.label}
              variant={variantOf(option)}
              hotkey={isFocused && index < 9 ? String(index + 1) : undefined}
              onPress={() => press(option)}
            />
          </Box>
        ))}
      </Box>
      {options.map((option, index) =>
        option.detail === '' ? null : (
          <Text key={`detail-${id}-${index}`} dimColor>{`${index + 1} ${option.label}: ${option.detail}`}</Text>
        ),
      )}
    </Box>
  )
}

/** The engine's own progress bar. */
export function progressBar({ Progress }: Elements, label: string, value: number, max: number) {
  return <Progress label={label} value={value} max={max} valueText={`${value}/${max}`} />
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
  const counts = [split.ok, split.error, split.warning]
  const isEmpty = counts.every(count => count === 0)
  const widths = isEmpty ? [] : barWidths(counts, Math.max(width, counts.filter(count => count > 0).length))

  if (isEmpty) return <Text dimColor>{RULE.repeat(width)}</Text>

  return (
    <Box>
      {widths.map((cells, index) => (cells === 0 ? null : <Text key={`split-${index}`} color={BAR_TONES[index]}>{BAR.repeat(cells)}</Text>))}
    </Box>
  )
}

/** Code with its lines numbered, or a diff drawn as hunks. */
export function codeBlock({ Code }: Elements, { source, path, startLine, isDiff }: CodeSource) {
  return isDiff ? <Code source={source} path={path} format="diff" /> : <Code source={source} path={path} startLine={startLine} />
}

/** A link on `target`, or the label as plain text when `usable` says there is nothing to open. */
function linkTo({ Link, Text }: Elements, { label }: LinkTarget, href: string | null) {
  return href === null || href.length > MAX_HREF ? <Text>{label}</Text> : <Link href={href} label={label} />
}

/** A place in a file as a link to `file://` and the absolute path; plain text when the path is missing or not absolute. */
export function fileLink(elements: Elements, link: LinkTarget) {
  const { target } = link
  const isAbsolute = target !== null && target.startsWith('/')

  return linkTo(elements, link, isAbsolute ? `file://${target.split('/').map(encodeURIComponent).join('/')}` : null)
}

/** A pull request as a link to its `http` or `https` address; plain text when there is none. */
export function pullLink(elements: Elements, link: LinkTarget) {
  return linkTo(elements, link, link.target !== null && URL_START.test(link.target) ? link.target : null)
}
