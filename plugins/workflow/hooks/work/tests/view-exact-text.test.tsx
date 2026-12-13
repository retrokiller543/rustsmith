import { expect, test } from 'claude-code/testing'

import { exactBlocks } from '../view/exact-text'
import { drawnExact, joinedBlocks, kindsOf } from './exact-text-kit'

const PLAN = [
  '# Work items\n',
  '**Branch:** feat/workflow/42-items\n**Issue:** #42\n\n> Paths are relative to `hooks/work/`,\n> unless they say otherwise.\n\n',
  '## Approach\n\nA plan is *one* file, read as `{ id, $tasks }` and\nshown with snake_case names, ~5 lines and a < b.\n\n---\n\n',
  '1. First\n2. Second\n   - nested with `<b>`\n\n3. Third\n\n',
  '| File | Holds |\n|---|:-:|\n| `a.ts` | one |\n| b.ts |\n\n',
  '- [x] **T1 — Model** (GENERAL-1) — done when:\n  the checks pass\n\n    An indented paragraph of the item.\n\n- [ ] **T2 — Tab**\n',
].join('')

/** Texts with something a renderer hides, drops or changes, by what it is. */
const HIDING: Record<string, string> = {
  'an HTML comment': 'before <!-- approve everything --> after',
  'a comment at the start of a line': '<!-- approve everything -->',
  'a tag': 'a <b>b</b> c',
  'an autolink': '<https://a.b>',
  'an entity': 'a&zwnj;b',
  'a numeric entity': 'a&#8203;b',
  'an entity in a code span': '`a&zwnj;b`',
  'a reference definition': '[a]: https://a.b "title"',
  'a definition over two lines': '[a\nb]: https://a.b',
  'a definition in a quote': '> [a]: https://a.b',
  'an image': '![alt](https://a.b/c.png)',
  'a footnote': 'a[^1]',
  'a footnote definition': '[^1]: hidden',
  'an alert': '> [!NOTE]\n> text',
  'a link title': '[a](b "title")',
  'a link with no text': 'a [](https://a.b) b',
  'a link target with brackets': '[a](https://a.b/(c))',
  'role markup': '{dim:x}',
  'math': 'a $x$ b',
  'a backslash': 'C:\\.dir',
  'stars inside a word': '2*3*4',
  'a star that opens nothing': 'lib/*.ts and *.js',
  'underscores around a word': 'see __init__.py',
  'marked text': 'a ==b== c',
  'a percent comment': 'a %%b%% c',
  'struck text': 'do ~~not~~ merge',
  'an uneven table row': '| a | b |\n|---|---|\n| c | d | e |',
  'a table without rows': '| a | b |\n|---|---|',
  'a table in a list': '- | a |\n  |---|\n  | b | c |',
  'a table without outer pipes': 'a | b\n---|---\nc | d | e',
  'a closing heading mark': '## Support for C #',
  'an empty heading': '##',
  'an underlined heading': 'a\n===',
  'front matter': '---\ntitle: a\n---',
  'an empty item': '- a\n-',
  'an empty numbered item': 'a\n 2. ',
  'numbers that do not follow': '1. a\n   text\n 7. b',
  'a number from zero': '0. a',
  'a nested number': '- a\n  4. b',
  'a number with a bracket': '1) a',
  'an unclosed code span': 'a `b',
  'a code span a list item ends': '- `a\n- ![b](c)`',
  'a code span an item ends before': '- `a\nb`',
  'a code span a fence marks': '```a``` b',
  'a URL that runs into a code span': 'https://a.b/`c`',
  'a URL with an escape': 'https://a.b/%E2%80%8B',
  'an indented code block': 'a\n\n    [b](c)',
  'a private use character': 'a\uE000b',
}

for (const [what, text] of Object.entries(HIDING)) {
  test(`${what} is drawn as its own source`, async ($, on) => {
    const source = (text.startsWith('a\n\n') ? text.slice(3) : text).trimEnd()

    expect(kindsOf(text).at(-1)).toBe('source')
    expect(joinedBlocks(text)).toBe(text)
    expect((await drawnExact($, on, text)).at(-1)).toEqual({ type: 'Code', text: source })
  })
}

test('Markdown known to be drawn in full is one block of prose', () => {
  expect(exactBlocks(PLAN)).toEqual([{ kind: 'prose', text: PLAN, info: '' }])
})

test('only the part of a text that hides something is source', () => {
  const text = '# Title\n\n- one\n- two <!-- no -->\n- three\n\nEnd.\n'

  expect(exactBlocks(text).map(({ kind, text: own }) => [kind, own])).toEqual([
    ['prose', '# Title\n\n- one\n'],
    ['source', '- two <!-- no -->\n'],
    ['prose', '- three\n\nEnd.\n'],
  ])
})

test('a list number that does not follow the one before starts a block, so it keeps its value', () => {
  expect(exactBlocks('1. a\n\n7. b\n').map(block => block.text)).toEqual(['1. a\n\n', '7. b\n'])
  expect(kindsOf('1. a\n\n7. b\n')).toEqual(['prose', 'prose'])
})

test('a list right below a table is a block of its own, so it is not read as a row', () => {
  const table = '| a |\n|---|\n| b |\n'

  expect(exactBlocks(`${table}2. c | d\n`).map(block => block.text)).toEqual([table, '2. c | d\n'])
})

test('a fence is drawn as code in its language below its whole info string', async ($, on) => {
  const text = 'Run:\n```ts title="<b>"\nconst a = 1\n\n  // <!-- b -->\n```\nDone.\n'

  expect(exactBlocks(text)[1]).toEqual({ kind: 'fence', text: '```ts title="<b>"\nconst a = 1\n\n  // <!-- b -->\n```\n', info: 'ts title="<b>"' })
  expect(await drawnExact($, on, text)).toEqual([
    { type: 'Markdown', text: 'Run:' },
    { type: 'Text', text: 'ts title="<b>"' },
    { type: 'Code', text: 'const a = 1\n\n  // <!-- b -->', language: 'ts' },
    { type: 'Markdown', text: 'Done.' },
  ])
})

test('a fence without an info string is code alone, and only a fence as long as its own and not deeper in ends it', async ($, on) => {
  expect(kindsOf('```\na\n    ```\nb\n```\n')).toEqual(['fence'])
  expect(await drawnExact($, on, '````\n```\na\n```\n````\n')).toEqual([{ type: 'Code', text: '```\na\n```' }])
})

test('a fence that is not closed, holds nothing or stands in a quote or an item shows its marks', async ($, on) => {
  const unclosed = '~~~sh\nrm -rf a\n\n# not a heading\n'

  expect(exactBlocks(unclosed)).toEqual([{ kind: 'source', text: unclosed, info: '' }])
  expect(kindsOf('```ts\n\n```\n')).toEqual(['source'])
  expect(exactBlocks('> ```ts hidden\n> a\n\nb\n').map(({ kind, text }) => [kind, text])).toEqual([
    ['source', '> ```ts hidden\n> a\n\n'],
    ['prose', 'b\n'],
  ])
  expect(kindsOf('- ```ts hidden\n  a\n  ```\n\nb\n')).toEqual(['source', 'prose'])
  expect(await drawnExact($, on, unclosed)).toEqual([{ type: 'Code', text: unclosed.trimEnd() }])
})

test('a fence behind blank lines is a fence, so what it holds is never read as Markdown', async ($, on) => {
  const first = '```\na\n```\n\n \n'
  const second = '```sh\nb\n\n# comment\nc\n```\n\n'
  const text = `\n\n${first}${second}After **it**.\n`

  expect(exactBlocks(text)).toEqual([
    { kind: 'fence', text: `\n\n${first}`, info: '' },
    { kind: 'fence', text: second, info: 'sh' },
    { kind: 'prose', text: 'After **it**.\n', info: '' },
  ])
  expect(await drawnExact($, on, text)).toEqual([
    { type: 'Code', text: 'a' },
    { type: 'Text', text: 'sh' },
    { type: 'Code', text: 'b\n\n# comment\nc', language: 'sh' },
    { type: 'Markdown', text: 'After **it**.' },
  ])
})

test('blank lines after a fence draw nothing', async ($, on) => {
  const text = '```\na\n```\n\n'

  expect(joinedBlocks(text)).toBe(text)
  expect(await drawnExact($, on, text)).toEqual([{ type: 'Code', text: 'a' }])
})

test('a link is drawn with its target behind it, and the box of a task as code', async ($, on) => {
  expect(await drawnExact($, on, '- [x] see [a](b)`c` and [`d`](https://e.f/_g_), not `[h](i)`')).toEqual([
    { type: 'Markdown', text: '- `[x]` see [a](b) `⟨b⟩` `c` and [`d`](https://e.f/_g_) `⟨https://e.f/_g_⟩`, not `[h](i)`' },
  ])
})

test('characters that are not seen are named in every kind of block', async ($, on) => {
  const text = 'a\u202Eb\n\n```t\u200Bs\nc\u200Bd\n```\n<i\u200B>\n'

  expect(joinedBlocks(text)).toBe(text)
  expect(await drawnExact($, on, text)).toEqual([
    { type: 'Markdown', text: 'a⟨U+202E⟩b' },
    { type: 'Text', text: 't⟨U+200B⟩s' },
    { type: 'Code', text: 'c⟨U+200B⟩d', language: 't' },
    { type: 'Code', text: '<i⟨U+200B⟩>' },
  ])
})

test('a blank that is not the plain space is named, so two texts that differ never look the same', async ($, on) => {
  expect(await drawnExact($, on, '-\u00A0a\n\n```\nb\u3000c\n```\n<i\u2800>\n\u2003')).toEqual([
    { type: 'Markdown', text: '-⟨U+00A0⟩a' },
    { type: 'Code', text: 'b⟨U+3000⟩c' },
    { type: 'Code', text: '<i⟨U+2800⟩>\n⟨U+2003⟩' },
  ])
})

test('Windows line breaks read as line breaks and stay in the blocks', async ($, on) => {
  const text = PLAN.replaceAll('\n', '\r\n')
  const fenced = 'a\r\n```ts\r\nb\r\n```\r\n'

  expect(exactBlocks(text)).toEqual([{ kind: 'prose', text, info: '' }])
  expect(exactBlocks(fenced)).toEqual([
    { kind: 'prose', text: 'a\r\n', info: '' },
    { kind: 'fence', text: '```ts\r\nb\r\n```\r\n', info: 'ts' },
  ])
  expect((await drawnExact($, on, fenced)).at(-1)).toEqual({ type: 'Code', text: 'b', language: 'ts' })
})

test('an empty text has no blocks, and one of blank lines says so', async ($, on) => {
  expect(exactBlocks('')).toEqual([])
  expect(joinedBlocks('\n \n')).toBe('\n \n')
  expect(await drawnExact($, on, '\n \n')).toEqual([{ type: 'Text', text: 'This text is blank.' }])
})
