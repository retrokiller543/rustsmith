import { expect, test } from 'claude-code/testing'

import { cellsOf, fitted } from '../view/cells'
import { headingsOf, lineCount, partsOf, revealed, sectionsOf } from '../view/plan-text'
import { lines } from './fixtures'

/** The most characters a part may have. */
const LIMIT = 20_000

/** Prose of about `length` characters in paragraphs with a blank line after each. */
function prose(length: number): string {
  return 'A line of a paragraph that goes on for a while.\n\n'.repeat(Math.ceil(length / 49))
}

/** The parts of a text, after checking what holds for those of every text: none is longer than one drawing takes, and joined they are the text. */
function cut(text: string): string[] {
  const parts = partsOf(text)

  expect(parts.join('')).toBe(text)
  expect(Math.max(...parts.map(part => revealed(part).length))).toBeLessThanOrEqual(LIMIT)

  return parts
}

test('a text that fits is one part, and so is an empty one', () => {
  expect(partsOf('')).toEqual([''])
  expect(partsOf('x'.repeat(LIMIT))).toHaveLength(1)
  expect(cut('x'.repeat(LIMIT + 1))).toHaveLength(2)
})

test('a part ends before the last `##` heading that fits, not at a later paragraph or a deeper heading', () => {
  const first = `# Plan\n\n${prose(9_000)}`
  const second = `## Second\n\n${prose(5_000)}### Deeper\n\n${prose(9_000)}`

  expect(cut(first + second)).toEqual([first, second])
})

test('without a heading that fits a part ends between two blocks', () => {
  const [first = '', second = ''] = cut(prose(30_000))

  expect(first.endsWith('.\n\n')).toBe(true)
  expect(second.startsWith('A line')).toBe(true)
})

/** Blocks with blank lines or headings inside them, which would be cut there if they were not known to be open. */
const BLOCKS: readonly [name: string, block: string][] = [
  ['a fence of backticks', lines('```sh', ...Array<string>(200).fill('# a comment\n\n## not a heading'), '```')],
  ['a fence of tildes that holds backticks', lines('~~~~', ...Array<string>(200).fill('```\n\n## not a heading\n~~~'), '~~~~')],
  ['a fence inside a list item', lines('- an item', '', '  ```', ...Array<string>(200).fill('  code\n\n  ## not a heading'), '  ```')],
  ['an HTML comment', lines('<!-- hidden', ...Array<string>(200).fill('text\n\n## not a heading'), '-->')],
  ['a table', lines('| a | b |', '|---|---|', ...Array<string>(400).fill('| one | two |'))],
]

for (const [name, block] of BLOCKS) {
  test(`${name} is not cut while it fits in a part`, () => {
    const before = prose(17_000)
    const parts = cut(`${before}${block}\n\n${prose(17_000)}`)

    expect(block.length).toBeGreaterThan(LIMIT - 17_000)
    expect(parts[0]).toBe(before)
    expect(parts[1]?.startsWith(block)).toBe(true)
  })
}

test('a fence longer than a part is cut at line ends, and the part with its end holds nothing after it', () => {
  const fence = lines('```', ...Array<string>(900).fill('a line of code that is fairly long\n'), '```')
  const after = `\n## Next\n\n${prose(500)}`
  const parts = cut(`${fence}${after}`)

  expect(parts).toHaveLength(3)
  expect(parts[0]?.endsWith('\n')).toBe(true)
  expect(parts[1]?.endsWith('```\n\n') || parts[1]?.endsWith('```\n')).toBe(true)
  expect(parts[2]?.startsWith('## Next')).toBe(true)
})

test('one long line is cut without parting a character or a line break', () => {
  const pairs = cut(`x${'\u{1F600}'.repeat(LIMIT)}`)
  const breaks = cut(`${'x'.repeat(LIMIT - 1)}\r\n${'y'.repeat(10)}`)

  expect(pairs.every(part => !/^[\uDC00-\uDFFF]/.test(part))).toBe(true)
  expect(breaks.every(part => !part.startsWith('\n'))).toBe(true)
})

test('characters that are spelled out count for the length they are drawn with', () => {
  expect(cut('\u200b'.repeat(LIMIT))).toHaveLength(8)
})

test('an outline has the `##` headings outside fences and comments, with the part each is in', () => {
  const text = `# Plan\n\n##\tGoal ##\n\n\`\`\`\n## in a fence\n\`\`\`\n\n<!--\n## in a comment\n-->\n### Deeper\n##No heading\n\n${prose(18_000)}## Sta\u202ecks\n\n${prose(5_000)}`
  const found = headingsOf(text)

  expect(found.map(({ title, part }) => [title, part])).toEqual([['Goal', 0], [revealed('Sta\u202ecks'), 1]])
  expect(found.map(({ at }) => text.slice(at, at + 5))).toEqual(['##\tGo', '## St'])
  expect(headingsOf('')).toEqual([])
})

test('a fence in a list item ends with the item, and one of the text does not end before its own end', () => {
  const titles = (text: string) => headingsOf(text).map(({ title }) => title)

  expect(titles('- ```\n  code\n\n## After\n')).toEqual(['After'])
  expect(titles('- item\n\n  ```\n  code\n\n## After\n')).toEqual(['After'])
  expect(titles('```\ncode\n\n## Inside\n')).toEqual([])
})

test('a part in sections starts one at each heading in it, and joined they are the part', () => {
  const text = `intro\n\n## One\n\na\n\n## Two\nb\n`
  const headings = headingsOf(text)
  const sections = sectionsOf(text, 0, headings)

  expect(sections).toEqual([{ heading: null, text: 'intro\n\n' }, { heading: 0, text: '## One\n\na\n\n' }, { heading: 1, text: '## Two\nb\n' }])
  expect(sectionsOf(text.slice(7), 7, headings).map(({ heading }) => heading)).toEqual([0, 1])
  expect(sectionsOf('no heading', 0, [])).toEqual([{ heading: null, text: 'no heading' }])
})

test('the line break a text ends with starts no line', () => {
  expect([lineCount('a\nb\n'), lineCount('a\nb'), lineCount('a')]).toEqual([2, 2, 1])
})

test('a text is cut to the cells it may take, and wide characters count for two', () => {
  expect(fitted('plain', 5)).toBe('plain')
  expect(fitted('plainer', 5)).toBe('plai…')
  expect(fitted('日本語', 4)).toBe('日…')
  expect(cellsOf(fitted('日本語日本語', 5))).toBe(5)
})
