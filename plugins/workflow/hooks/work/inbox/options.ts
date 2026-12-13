import type { AnswerKind, Option } from '../../../types'

const MAX_OPTIONS = 4
const MAX_LABEL = 60
const ANSWER_KINDS: readonly AnswerKind[] = ['choice', 'multi', 'confirm', 'text']

/** The options of a yes or no question that came with none. */
const YES_NO: readonly Option[] = [
  { label: 'Yes', detail: '', isRecommended: false },
  { label: 'No', detail: '', isRecommended: false },
]

/** A text on one line, its runs of white space made single spaces. */
export function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function stringOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** One option from a bare label or an object; `recommended` and `isRecommended` both say it is recommended. A label too long for one line is cut and goes whole to the start of the detail. */
function readOption(raw: unknown): Option | null {
  const { label, detail, recommended, isRecommended } = (typeof raw === 'object' && raw !== null ? raw : { label: raw }) as Record<string, unknown>
  const whole = oneLine(stringOf(label))
  const rest = stringOf(detail)

  if (whole === '') return null

  const isCut = whole.length > MAX_LABEL

  return {
    label: isCut ? `${whole.slice(0, MAX_LABEL - 1)}…` : whole,
    detail: isCut ? [whole, rest].filter(part => part !== '').join('\n\n') : rest,
    isRecommended: recommended === true || isRecommended === true,
  }
}

/** Reads the options a tool or a stored question holds: strings and `{ label, detail?, recommended? }`; keeps four, in order, and only the first recommendation. */
export function readOptions(raw: unknown): Option[] {
  const read = Array.isArray(raw) ? raw.flatMap((one: unknown) => readOption(one) ?? []).slice(0, MAX_OPTIONS) : []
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
