import { expect, test } from 'claude-code/testing'

import { rowsFor } from '../view/field-rows'

/** A box that leaves ten columns for the text, beside the hint. */
const TEN = 33

/** More rows than any text here takes. */
const TALL = 60

const CASES: { what: string; text: string; columns?: number; bodyRows?: number; rows: number }[] = [
  { what: 'no text takes the fewest rows', text: '', rows: 2 },
  { what: 'a short text takes the fewest rows', text: 'two', rows: 2 },
  { what: 'a text wraps at its words', text: 'one two three four', rows: 3 },
  { what: 'a line one short of three rows takes three', text: 'a'.repeat(29), rows: 3 },
  { what: 'a line that just fills three rows takes one more, for the cursor', text: 'a'.repeat(30), rows: 4 },
  { what: 'a word longer than a row takes several', text: 'a'.repeat(45), rows: 5 },
  { what: 'a word longer than a row starts on its own row', text: `one ${'a'.repeat(25)}`, rows: 4 },
  { what: 'each line takes its own row, empty ones too', text: 'one\n\ntwo\nthree', rows: 4 },
  { what: 'a line break at the end takes the row the cursor is on', text: 'one\ntwo\n', rows: 3 },
  { what: 'a wide character takes two columns', text: '漢'.repeat(14), rows: 3 },
  { what: 'a wide character is not split over two rows', text: `a${'漢'.repeat(14)}`, rows: 4 },
  { what: 'a box narrower than the hint still gives each character a row', text: 'abcd', columns: 5, rows: 5 },
  { what: 'a text taller than the window takes what the rows that stay leave of it', text: 'a\n'.repeat(30), bodyRows: 24, rows: 13 },
  { what: 'a text that fits the window takes no more than it needs', text: 'a\n'.repeat(7), bodyRows: 24, rows: 8 },
  { what: 'a window that leaves the rows of a text and the row of its cursor shows both', text: 'a'.repeat(30), bodyRows: 15, rows: 4 },
  { what: 'a window one row lower than that gives the field one row less, so that it stays inside the window', text: 'a'.repeat(30), bodyRows: 14, rows: 3 },
  { what: 'a window lower than the rows that stay leaves the fewest rows', text: 'a\n'.repeat(30), bodyRows: 6, rows: 2 },
]

for (const { what, text, columns = TEN, bodyRows = TALL, rows } of CASES) {
  test(`in the answer field ${what}`, () => {
    expect(rowsFor(text, { columns, bodyRows })).toBe(rows)
  })
}
