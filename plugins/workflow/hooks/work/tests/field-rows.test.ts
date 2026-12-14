import { expect, test } from 'claude-code/testing'

import { rowsFor } from '../view/field-rows'

/** A box that leaves ten columns for the text, beside the hint. */
const TEN = 33

const CASES: { what: string; text: string; columns?: number; rows: number }[] = [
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
]

for (const { what, text, columns = TEN, rows } of CASES) {
  test(`in the answer field ${what}`, () => {
    expect(rowsFor(text, columns)).toBe(rows)
  })
}
