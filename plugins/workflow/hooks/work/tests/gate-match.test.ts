import { expect, test } from 'claude-code/testing'

import { movedTo, parseHunks, type Hunk } from '../gate/hunks'
import { matchRows } from '../gate/match'
import { finding, row } from './gate-kit'

const hunk = (oldStart: number, oldLines: number, newStart: number, newLines: number, oldPath = 'a.rs'): Hunk => ({ oldStart, oldLines, newStart, newLines, oldPath })

test('parseHunks reads the regions of a changed file, with counts that default to one', () => {
  const diff = ['diff --git a/src/a.rs b/src/a.rs', '--- a/src/a.rs', '+++ b/src/a.rs', '@@ -3 +3,2 @@', '-x', '+y', '+z', '@@ -10,2 +11,0 @@', '-p', '-q', ''].join('\n')

  expect(parseHunks(diff).get('src/a.rs')).toEqual([hunk(3, 1, 3, 2, 'src/a.rs'), hunk(10, 2, 11, 0, 'src/a.rs')])
})

test('parseHunks follows a rename, with or without changes, and added and deleted files', () => {
  const diff = [
    'diff --git a/old.rs b/new.rs',
    'similarity index 100%',
    'rename from old.rs',
    'rename to new.rs',
    'diff --git a/m.rs b/n.rs',
    'rename from m.rs',
    'rename to n.rs',
    '--- a/m.rs',
    '+++ b/n.rs',
    '@@ -4 +4 @@',
    '-a',
    '+b',
    'diff --git a/added.rs b/added.rs',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/added.rs',
    '@@ -0,0 +1,3 @@',
    '+1',
    'diff --git a/gone.rs b/gone.rs',
    'deleted file mode 100644',
    '--- a/gone.rs',
    '+++ /dev/null',
    '@@ -1,2 +0,0 @@',
    '-1',
    '-2',
    '',
  ].join('\n')
  const hunks = parseHunks(diff)

  expect(hunks.get('new.rs')).toEqual([hunk(0, 0, 0, 0, 'old.rs')])
  expect(hunks.get('n.rs')?.at(-1)).toEqual(hunk(4, 1, 4, 1, 'm.rs'))
  expect(hunks.get('added.rs')).toEqual([hunk(0, 0, 1, 3, 'added.rs')])
  expect(hunks.get('gone.rs')).toEqual([hunk(1, 2, 0, 0, 'gone.rs')])
})

test('parseHunks reads paths git quotes, and a removed line that looks like a header is no header', () => {
  const diff = ['diff --git "a/d\\303\\244 \\"q\\".rs" "b/d\\303\\244 \\"q\\".rs"', '--- "a/d\\303\\244 \\"q\\".rs"', '+++ "b/d\\303\\244 \\"q\\".rs"', '@@ -1 +1 @@', '--- a/x', '+++ b/x', ''].join('\n')

  expect([...parseHunks(diff).keys()]).toEqual(['dä "q".rs'])
})

test('parseHunks gives nothing for an empty diff or a binary file', () => {
  expect(parseHunks('').size).toBe(0)
  expect(parseHunks('diff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ\n').size).toBe(0)
})

test('movedTo gives the range of new lines a line covers', () => {
  expect(movedTo([hunk(0, 0, 1, 10)], 5)).toEqual({ from: 15, to: 15 })
  expect(movedTo([hunk(10, 3, 10, 1)], 9)).toEqual({ from: 9, to: 9 })
  expect(movedTo([hunk(10, 3, 10, 1)], 20)).toEqual({ from: 18, to: 18 })
  expect(movedTo([hunk(10, 3, 10, 3)], 11)).toEqual({ from: 10, to: 12 })
  expect(movedTo([hunk(10, 3, 9, 0)], 11)).toEqual({ from: 10, to: 10 })
  expect(movedTo([hunk(5, 0, 6, 2)], 5)).toEqual({ from: 5, to: 5 })
  expect(movedTo([hunk(5, 0, 6, 2)], 6)).toEqual({ from: 8, to: 8 })
})

const at = (id: string, line: number | null, text = '', file = 'a.rs') =>
  row({ id, rule: 'GENERAL-2', file, line, finding: `GENERAL-2 ${file}${line === null ? '' : `:${line}`}${text === '' ? '' : ` ${text}`}` })
const found = (line: number | null, file = 'a.rs', text = '') => finding({ rule: 'GENERAL-2', file, line, text })

test('the same rule and file at another place is no match', () => {
  expect(matchRows([at('F1', 5)], [found(40)], new Map()).size).toBe(0)
})

test('ten lines added above keep the same row, and reworded text does not matter', () => {
  const hunks = new Map([['a.rs', [hunk(0, 0, 1, 10)]]])

  expect(matchRows([at('F1', 5)], [found(15, 'a.rs', 'now worded otherwise')], hunks)).toEqual(new Map([['F1', 0]]))
})

test('with no line on either side, a row and a finding match only when each is the only one', () => {
  expect(matchRows([at('F1', null)], [found(null)], new Map())).toEqual(new Map([['F1', 0]]))
  expect(matchRows([at('F1', null), at('F2', null)], [found(null)], new Map())).toEqual(new Map())
  expect(matchRows([at('F1', null)], [found(null), found(null)], new Map())).toEqual(new Map())
})

test('a row follows its file through a rename and ignores another rule or file', () => {
  const hunks = new Map([['b.rs', [hunk(0, 0, 0, 0, 'a.rs')]]])

  expect(matchRows([at('F1', 7)], [found(7, 'b.rs')], hunks)).toEqual(new Map([['F1', 0]]))
  expect(matchRows([at('F1', 7)], [found(7, 'c.rs'), finding({ rule: 'GENERAL-3', file: 'a.rs', line: 7 })], new Map()).size).toBe(0)
})

test('each finding matches one row', () => {
  expect(matchRows([at('F1', 7), at('F2', 7)], [found(7)], new Map())).toEqual(new Map([['F1', 0]]))
})

test('a finding two lines off is the same row, four lines off with other text is not', () => {
  expect(matchRows([at('F1', 10, 'leak')], [found(12, 'a.rs', 'other')], new Map())).toEqual(new Map([['F1', 0]]))
  expect(matchRows([at('F1', 10, 'leak')], [found(14, 'a.rs', 'other')], new Map()).size).toBe(0)
})

test('equal text matches however far away', () => {
  expect(matchRows([at('F1', 10, 'leak')], [found(50, 'a.rs', 'leak')], new Map())).toEqual(new Map([['F1', 0]]))
})

test('a row never takes a finding that another row fits better', () => {
  const rows = [at('F1', 10), at('F2', 12)]

  expect(matchRows(rows, [found(11), found(12)], new Map())).toEqual(new Map([['F2', 1], ['F1', 0]]))
})

test('a row inside a replaced block matches a finding elsewhere in that block', () => {
  const hunks = new Map([['a.rs', [hunk(10, 3, 10, 8)]]])

  expect(matchRows([at('F1', 11)], [found(17)], hunks)).toEqual(new Map([['F1', 0]]))
})

test('parseHunks reads a character outside the basic plane in a quoted path', () => {
  const diff = ['diff --git "a/\\"\u{1F600}.rs" "b/\\"\u{1F600}.rs"', '--- "a/\\"\u{1F600}.rs"', '+++ "b/\\"\u{1F600}.rs"', '@@ -1 +1 @@', ''].join('\n')

  expect([...parseHunks(diff).keys()]).toEqual(['"\u{1F600}.rs'])
})

test('a row put aside and a row fixed, neither with a line, do not hide each other from a single finding', () => {
  const rows = [row({ id: 'F1', rule: 'GENERAL-2', file: 'a.rs', finding: 'GENERAL-2 a.rs X' }), row({ id: 'F2', rule: 'GENERAL-2', file: 'a.rs', finding: 'GENERAL-2 a.rs Y' })]

  expect(matchRows(rows, [found(null, 'a.rs', 'X')], new Map())).toEqual(new Map([['F1', 0]]))
  expect(matchRows(rows, [found(null, 'a.rs', 'X')], null)).toEqual(new Map([['F1', 0]]))
})
