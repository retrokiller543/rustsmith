import { linesOf } from '../one-line'
import { cellsOf } from './cells'

/** The columns the engine keeps free on every row of a field, for the hint beside it, `⏎ Keep · \⏎ new line`, and the gap before that. */
const HINT_CELLS = 23

/** The fewest rows the field has, so that it looks like a place to write in. */
export const FEWEST_ROWS = 2

/** The most rows of the pane that stand outside what scrolls, in a narrow pane where they wrap: two of tabs, one under them and the title row of the attached work, one that counts the answers, two of buttons, three of keys, and the one the engine says how much is hidden in. */
const PINNED_ROWS = 11

/** The room an answer field is drawn in: the columns of its box, and the rows the pane may show at once. */
export type FieldRoom = { columns: number; bodyRows: number }

/** How many rows a line takes when it wraps at words in `room` columns. A word longer than a row goes on over the next ones, and a wide character that does not fit at the end of a row starts the next. */
function rowsOfLine(line: string, room: number): number {
  let rows = 1
  let used = 0

  for (const word of line.match(/\S+\s*|\s+/gu) ?? []) {
    if (used > 0 && used + cellsOf(word) > room) {
      rows += 1
      used = 0
    }

    for (const char of word) {
      const cells = cellsOf(char)

      if (used > 0 && used + cells > room) {
        rows += 1
        used = 0
      }

      used += cells
    }
  }

  return rows
}

/** How many rows the answer field needs in its room, so that none of its text scrolls out of sight. It is never taller than what the window shows beside the rows that stay, since the row with the cursor would be under the edge of the pane: a longer text scrolls inside the field, which keeps the cursor in view. Each line is counted with a place for the cursor after it, so a line that just fills its row counts one row more: a row too many is only empty, and one too few hides the top of the text. */
export function rowsFor(text: string, { columns, bodyRows }: FieldRoom): number {
  const width = Math.max(1, columns - HINT_CELLS)
  const rows = linesOf(text).reduce((sum, line) => sum + rowsOfLine(`${line} `, width), 0)

  return Math.max(FEWEST_ROWS, Math.min(rows, bodyRows - PINNED_ROWS))
}
