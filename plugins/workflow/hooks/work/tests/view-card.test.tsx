import { expect, test } from 'claude-code/testing'

import type { Split } from '../view/card'
import { cellsOf } from '../view/cells'
import { card, chip, choiceButtons, codeBlock, fileLink, placeLink, progressBar, pullLink, sectionRule, splitBar } from '../view/card'
import type { Elements } from '../view/shared'
import { drawingPane } from './drawing-kit'
import { texts } from './session-kit'
import { OPTIONS, onPressOf } from './view-card-kit'

const WIDTHS = [48, 24]
const NO_DETAILS = new Map()

for (const columns of WIDTHS) {
  test(`a card is a bordered box in the colour of its state, bold while focused, at ${columns} columns`, async ($, on) => {
    const pane = drawingPane($, on)
    const ui = await pane.draw(columns, elements => (
      <elements.Box>
        {card(elements, { id: 'a', tone: 'warning', isFocused: false }, chip(elements, 'GATE', 'error'))}
        {card(elements, { id: 'b', tone: 'success', isFocused: true }, sectionRule(elements, 'Plan', columns - 4))}
      </elements.Box>
    ))
    const [first, second] = [await ui.find({ key: 'card-a' }), await ui.find({ key: 'card-b' })]

    expect(first?.props).toMatchObject({ borderStyle: 'round', borderColor: 'warning' })
    expect(second?.props).toMatchObject({ borderStyle: 'bold', borderColor: 'success' })
    expect((await ui.find({ type: 'Text', text: ' GATE ' }))?.props).toMatchObject({ color: 'error', inverse: true })
    expect([...(await ui.find({ type: 'Text', text: /^Plan / }))!.text]).toHaveLength(columns - 4)
    await ui.unmount()
  })

  test(`only the focused item's choices take digits, and the recommended one is primary until another is picked, at ${columns} columns`, async ($, on) => {
    const pane = drawingPane($, on)
    const ui = await pane.draw(columns, elements => (
      <elements.Box flexDirection="column">
        {choiceButtons(elements, { id: 'f', options: OPTIONS, picked: [], isFocused: true, columns, details: NO_DETAILS }, () => undefined)}
        {choiceButtons(elements, { id: 'u', options: OPTIONS, picked: [], isFocused: false, columns, details: NO_DETAILS }, () => undefined)}
        {choiceButtons(elements, { id: 'p', options: OPTIONS, picked: ['Defer'], isFocused: true, columns, details: NO_DETAILS }, () => undefined)}
      </elements.Box>
    ))
    const button = async (key: string) => (await ui.find({ key }))?.props

    expect((await button('choice-f-0'))?.hotkey).toBe('1')
    expect((await button('choice-f-2'))?.hotkey).toBe('3')
    expect((await button('choice-u-0'))?.hotkey).toBeUndefined()
    expect([(await button('choice-f-0'))?.variant, (await button('choice-f-1'))?.variant]).toEqual(['primary', undefined])
    expect([(await button('choice-p-0'))?.variant, (await button('choice-p-1'))?.variant]).toEqual([undefined, 'primary'])
    expect([(await button('choice-f-0'))?.label, (await button('choice-u-0'))?.label]).toEqual(['1 Fix', 'Fix'])

    await ui.unmount()
  })

  test(`a split bar is as wide as asked and every state with a count keeps a cell, at ${columns} columns`, async ($, on) => {
    const pane = drawingPane($, on)
    const width = columns - 4
    const bar = async (split: Split) => {
      const ui = await pane.draw(columns, elements => splitBar(elements, split, width))
      const parts = (await ui.findAll({ type: 'Text' })).map(text => ({ tone: text.props.color, cells: [...text.text] }))

      await ui.unmount()

      return parts
    }
    const mixed = await bar({ ok: 20, error: 1, warning: 3 })
    const lone = await bar({ ok: 0, error: 2, warning: 0 })
    const none = await bar({ ok: 0, error: 0, warning: 0 })

    expect(mixed.map(part => part.tone)).toEqual(['success', 'error', 'warning'])
    expect(mixed.reduce((sum, part) => sum + part.cells.length, 0)).toBe(width)
    expect(Math.min(...mixed.map(part => part.cells.length))).toBeGreaterThanOrEqual(1)
    expect(mixed[0]!.cells.length).toBeGreaterThan(mixed[2]!.cells.length)
    expect(mixed.every(part => part.cells.every(cell => cell === '━'))).toBe(true)
    expect(lone).toEqual([{ tone: 'error', cells: Array<string>(width).fill('━') }])
    expect(none).toEqual([{ tone: undefined, cells: Array<string>(width).fill('─') }])
  })
}

test('pressing a choice hands its option to the callback', async ($, on) => {
  const pane = drawingPane($, on)
  const picks: string[] = []
  let elements: Elements | undefined
  const ui = await pane.draw(48, drawing => {
    elements = drawing

    return <drawing.Box />
  })
  const tree = choiceButtons(elements!, { id: 'f', options: OPTIONS, picked: [], isFocused: true, columns: 48, details: NO_DETAILS }, option => picks.push(option.label))

  onPressOf(tree, 'choice-f-1')?.()
  onPressOf(tree, 'choice-f-0')?.()
  expect(picks).toEqual(['Defer', 'Fix'])
  await ui.unmount()
})

test('progress, code and links draw the engine elements, and a link without a usable target is plain text', async ($, on) => {
  const pane = drawingPane($, on)
  const long = `https://example.com/${'a'.repeat(2100)}`
  const ui = await pane.draw(48, elements => (
    <elements.Box flexDirection="column">
      {progressBar(elements, 'Tasks', 3, 10)}
      {codeBlock(elements, { source: '@@ -1 +1 @@\n-a\n+b', path: 'io.rs', format: 'diff' })}
      {codeBlock(elements, { source: 'let n = 1', path: 'io.rs', format: 'source', startLine: 40 })}
      {fileLink(elements, { label: 'io.rs:41', target: '/work/my tree/io.rs' })}
      {fileLink(elements, { label: 'src/io.rs:7', target: 'src/io.rs' })}
      {fileLink(elements, { label: 'nowhere', target: null })}
      {pullLink(elements, { label: '#55', target: 'https://github.com/acme/app/pull/55' })}
      {pullLink(elements, { label: '#56', target: 'javascript:alert(1)' })}
      {pullLink(elements, { label: '#57', target: long })}
    </elements.Box>
  ))
  const codes = await ui.findAll({ type: 'Code' })
  const hrefs = (await ui.findAll({ type: 'Link' })).map(link => [link.props.label, link.props.href])
  const drawn = await texts(ui)

  expect(await ui.find({ type: 'Text', text: '3/10' })).toBeDefined()
  expect(codes.map(code => code.props.format)).toEqual(['diff', undefined])
  expect(codes[1]?.props.startLine).toBe(40)
  expect(hrefs).toEqual([['io.rs:41', 'file:///work/my%20tree/io.rs'], ['#55', 'https://github.com/acme/app/pull/55']])
  expect(drawn.slice(-4)).toEqual(['src/io.rs:7', 'nowhere', '#56', '#57'])
  await ui.unmount()
})

const PLACES: { what: string; file: string; link?: [string, string]; text?: string }[] = [
  { what: 'a path in the worktree', file: 'src/io.rs', link: ['io.rs:7', 'file:///w/tree/src/io.rs'] },
  { what: 'an absolute path in the worktree', file: '/w/tree/src/io.rs', link: ['io.rs:7', 'file:///w/tree/src/io.rs'] },
  { what: 'a path that goes up and stays in the worktree', file: 'src/../docs/./a.md', link: ['a.md:7', 'file:///w/tree/docs/a.md'] },
  { what: 'a path that goes up out of the worktree', file: '../../etc/passwd', text: '/etc/passwd:7' },
  { what: 'an absolute path outside the worktree', file: '/etc/passwd', text: '/etc/passwd:7' },
  { what: 'an absolute path that goes up out of the worktree', file: '/w/tree/../io.rs', text: '/w/io.rs:7' },
  { what: "a folder whose name starts with the worktree's", file: '../tree-old/io.rs', text: '/w/tree-old/io.rs:7' },
]

for (const worktree of ['/w/tree', '/w/other/../tree/']) {
  for (const { what, file, link, text } of PLACES) {
    test(`${what} ${worktree} is ${link === undefined ? 'its whole path as plain text' : 'a link to the file'}`, async ($, on) => {
      const ui = await drawingPane($, on).draw(48, elements => placeLink(elements, { worktree, file, line: 7 }))

      expect((await ui.findAll({ type: 'Link' })).map(one => [one.props.label, one.props.href])).toEqual(link === undefined ? [] : [link])
      expect(await texts(ui)).toEqual(text === undefined ? [] : [text])
      await ui.unmount()
    })
  }
}

test('a path that cannot be encoded gives its label as plain text', async ($, on) => {
  const pane = drawingPane($, on)
  const ui = await pane.draw(48, elements => fileLink(elements, { label: 'io.rs:1', target: '/a/\ud800b' }))

  expect(await ui.find({ type: 'Text', text: 'io.rs:1' })).toBeDefined()
  expect(await ui.find({ type: 'Link' })).toBeUndefined()
  await ui.unmount()
})

test('characters that draw as nothing in agent text are spelled out, and the options keep their text', async ($, on) => {
  const pane = drawingPane($, on)
  const options = [{ label: 'a\u202Eb', detail: '', isRecommended: false }]
  const picks: string[] = []
  let choices: unknown
  const ui = await pane.draw(48, elements => (
    <elements.Box flexDirection="column">
      {(choices = choiceButtons(elements, { id: 'r', options, picked: ['a\u202Eb'], isFocused: true, columns: 48, details: NO_DETAILS }, option => picks.push(option.label)))}
      {chip(elements, 'G\u200BA\u{10EEEE}TE', 'error')}
      {sectionRule(elements, 'P\u202Ea', 20)}
      {fileLink(elements, { label: 'x\u202Ey', target: '/x' })}
      {pullLink(elements, { label: '#5\u{10EEEE}', target: null })}
      {codeBlock(elements, { source: 'a\u001Bb\u202Ec', path: 'p\u001B.rs', format: 'source', startLine: 1 })}
      {codeBlock(elements, { source: '@@ -1 +1 @@\n-a\u001B\n+b', path: 'p\u202E.rs', format: 'diff' })}
      {progressBar(elements, 'T\u001Bt', 1, 2)}
    </elements.Box>
  ))
  const drawn = await texts(ui)

  expect(drawn).toContain(' G⟨U+200B⟩A⟨U+10EEEE⟩TE ')
  expect(drawn).toContain('#5⟨U+10EEEE⟩')
  expect([...drawn.find(text => text.startsWith('P⟨'))!]).toHaveLength(20)
  expect((await ui.find({ key: 'choice-r-0' }))?.props).toMatchObject({ label: '1 A⟨U+202E⟩b', variant: 'primary' })
  expect((await ui.find({ type: 'Link' }))?.props.label).toBe('x⟨U+202E⟩y')
  expect((await ui.findAll({ type: 'Code' })).map(code => [code.props.path, code.props.source])).toEqual([
    ['p⟨U+001B⟩.rs', 'a⟨U+001B⟩b⟨U+202E⟩c'],
    ['p⟨U+202E⟩.rs', '@@ -1 +1 @@\n-a⟨U+001B⟩\n+b'],
  ])
  expect(drawn.some(text => text.includes('T⟨U+001B⟩t'))).toBe(true)
  onPressOf(choices, 'choice-r-0')?.()
  expect(picks).toEqual(['a\u202Eb'])
  await ui.unmount()
})

test('the detail of an option is drawn as it is given, under the label of its option', async ($, on) => {
  const pane = drawingPane($, on)
  const ui = await pane.draw(48, elements => choiceButtons(elements, { id: 'd', options: OPTIONS, picked: [], isFocused: true, columns: 48, details: new Map([[1, <elements.Text italic>later</elements.Text>]]) }, () => undefined))

  expect(await texts(ui)).toEqual(['2 Defer', 'later'])
  await ui.unmount()
})

test('an option whose button does not fit is listed in full under the buttons', async ($, on) => {
  const long = 'L'.repeat(40)
  const options = [{ label: 'Fix', detail: '', isRecommended: false }, { label: long, detail: '', isRecommended: false }]
  const pane = drawingPane($, on)
  const ui = await pane.draw(24, elements => choiceButtons(elements, { id: 'w', options, picked: [], isFocused: true, columns: 24, details: NO_DETAILS }, () => undefined))
  const drawn = await texts(ui)

  expect(drawn).toContain(`2 ${long}`)
  expect(drawn.some(text => text.startsWith('1 '))).toBe(false)
  await ui.unmount()
})

test('an address is measured as the engine measures it, after percent-encoding', async ($, on) => {
  const pane = drawingPane($, on)
  const ui = await pane.draw(48, elements => (
    <elements.Box flexDirection="column">
      {pullLink(elements, { label: 'long', target: `https://x.y/${'\u00e9'.repeat(2000)}` })}
      {pullLink(elements, { label: 'short', target: 'https://x.y/\u00e9' })}
    </elements.Box>
  ))

  expect((await ui.findAll({ type: 'Link' })).map(link => link.props.href)).toEqual(['https://x.y/%C3%A9'])
  expect(await ui.find({ type: 'Text', text: 'long' })).toBeDefined()
  await ui.unmount()
})

test('cells are counted as a terminal draws them', () => {
  expect([cellsOf('abc'), cellsOf('\u898B\u51FA\u3057'), cellsOf('\u{1F600}'), cellsOf('e\u0301')]).toEqual([3, 6, 2, 1])
})

test('wide characters are measured in cells: a wide option is listed and a wide heading keeps its width', async ($, on) => {
  const wide = '\u898B'.repeat(16)
  const options = [{ label: wide, detail: '', isRecommended: false }]
  const pane = drawingPane($, on)
  const ui = await pane.draw(24, elements => (
    <elements.Box flexDirection="column">
      {choiceButtons(elements, { id: 'c', options, picked: [], isFocused: true, columns: 24, details: NO_DETAILS }, () => undefined)}
      {sectionRule(elements, '\u898B\u51FA\u3057\u898B\u51FA', 20)}
    </elements.Box>
  ))
  const drawn = await texts(ui)

  expect(drawn).toContain(`1 ${wide}`)
  expect(cellsOf(drawn.find(text => text.startsWith('\u898B\u51FA'))!)).toBe(20)
  await ui.unmount()
})

test('figures that are no figures, a line number the engine does not take and a blank label leave the pane drawn', async ($, on) => {
  const pane = drawingPane($, on)
  const ui = await pane.draw(48, elements => (
    <elements.Box flexDirection="column">
      {progressBar(elements, '  ', Number.NaN, 0)}
      {splitBar(elements, { ok: 1.5, error: -2, warning: Number.NaN }, 5.5)}
      {splitBar(elements, { ok: 0, error: 0, warning: 0 }, -3)}
      {codeBlock(elements, { source: 'x', path: 'a.rs', format: 'source', startLine: 0 })}
      {codeBlock(elements, { source: 'x', path: 'a.rs', format: 'source', startLine: 1_000_000_001 })}
      {fileLink(elements, { label: '', target: '/a' })}
      {fileLink(elements, { label: '  ', target: '/b' })}
      {sectionRule(elements, 'Plan', Number.NaN)}
    </elements.Box>
  ))

  expect((await ui.findAll({ type: 'Code' })).map(code => code.props.startLine)).toEqual([1, 1_000_000_000])
  expect((await ui.findAll({ type: 'Link' })).map(link => [link.props.label, link.props.href])).toEqual([[undefined, 'file:///a'], [undefined, 'file:///b']])
  expect(await ui.find({ type: 'Progress' })).toBeDefined()
  await ui.unmount()
})
