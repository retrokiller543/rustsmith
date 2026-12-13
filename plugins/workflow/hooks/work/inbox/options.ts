import type { AnswerKind, Option } from '../../../types'
import { oneLine } from '../one-line'

const MAX_OPTIONS = 4
const MAX_LABEL = 60
export const ANSWER_KINDS: readonly AnswerKind[] = ['choice', 'multi', 'confirm', 'text']

/** The options of a yes or no question that came with none. */
const YES_NO: readonly Option[] = [
  { label: 'Yes', detail: '', isRecommended: false },
  { label: 'No', detail: '', isRecommended: false },
]

/** A tool input as text: a string without its surrounding space, else empty. */
export function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** One option from a bare label or an object; `recommended` and `isRecommended` both say it is recommended. The label is whole here: a long one is cut by `readOptions`. */
function readOption(raw: unknown): Option | null {
  const { label, detail, recommended, isRecommended } = (typeof raw === 'object' && raw !== null ? raw : { label: raw }) as Record<string, unknown>
  const whole = oneLine(text(label))

  return whole === '' ? null : { label: whole, detail: text(detail), isRecommended: recommended === true || isRecommended === true }
}

/** A label of at most 60 characters (counted as characters, not UTF-16 units) that no other label has: a whole one that is free, else cut with `…` and numbered until it is. */
function fit(whole: string, taken: ReadonlySet<string>): string {
  const chars = [...whole]

  if (chars.length <= MAX_LABEL && !taken.has(whole)) return whole

  for (let number = 1; ; number += 1) {
    const tail = number === 1 ? '…' : `… ${number}`
    const label = `${chars.slice(0, MAX_LABEL - [...tail].length).join('')}${tail}`

    if (!taken.has(label)) return label
  }
}

/** Reads the options a tool or a stored question holds: strings and `{ label, detail?, recommended? }`; keeps four, in order, drops a repeat of an earlier label, and keeps only the first recommendation. */
export function readOptions(raw: unknown): Option[] {
  const wholes = new Set<string>()
  const labels = new Set<string>()
  const read: Option[] = []

  for (const one of Array.isArray(raw) ? (raw as unknown[]) : []) {
    const option = readOption(one)

    if (option === null || wholes.has(option.label) || read.length === MAX_OPTIONS) continue

    wholes.add(option.label)

    const label = fit(option.label, labels)

    labels.add(label)
    read.push({ ...option, label, detail: label === option.label ? option.detail : [option.label, option.detail].filter(part => part !== '').join('\n\n') })
  }

  const first = read.findIndex(option => option.isRecommended)

  return read.map((option, index) => ({ ...option, isRecommended: index === first }))
}

/** The kind of answer: an unknown or missing one is `choice` with options and `text` without; a choice or several without options is text. */
export function readAnswerKind(raw: unknown, options: readonly Option[]): AnswerKind {
  const asked = ANSWER_KINDS.find(kind => kind === raw)

  if (asked === 'confirm' || asked === 'text') return asked

  return options.length > 0 ? (asked ?? 'choice') : 'text'
}

/** The options and kind of a question from what a tool or file gave; a yes or no question without options gets Yes and No. */
export function readChoices(rawOptions: unknown, rawKind: unknown): { options: Option[]; answer: AnswerKind } {
  const options = readOptions(rawOptions)
  const answer = readAnswerKind(rawKind, options)

  return { options: answer === 'confirm' && options.length === 0 ? YES_NO.map(option => ({ ...option })) : options, answer }
}
