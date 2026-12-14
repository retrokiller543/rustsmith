import { expect, test } from 'claude-code/testing'

import { prepareTexts } from '../view/markdown'
import { drawingPane } from './drawing-kit'
import { markdownKit } from './markdown-kit'

const TEXT = { id: 'q1', text: 'a **b**', columns: 48 }

test('without prismantis a text is a Markdown element with that text', async $ => {
  const { engine, drawing, textOf } = markdownKit($)
  const drawn = await prepareTexts(engine, drawing, [TEXT])

  expect(textOf(drawn.get('q1'))).toBe('a **b**')
})

test('prismantis answering undefined or throwing gives the same Markdown element', async $ => {
  const { drawing, textOf, withPrismantis } = markdownKit($)
  const silent = await prepareTexts(withPrismantis(async () => undefined), drawing, [TEXT])
  const broken = await prepareTexts(
    withPrismantis(async () => {
      throw new Error('no')
    }),
    drawing,
    [TEXT],
  )

  expect(textOf(silent.get('q1'))).toBe('a **b**')
  expect(textOf(broken.get('q1'))).toBe('a **b**')
})

test('prismantis answering a tree gives that tree, asked with the surface, the text and the columns', async $ => {
  const { drawing, tree, withPrismantis, asked } = markdownKit($)
  const drawn = await prepareTexts(withPrismantis(async () => tree), drawing, [TEXT])

  expect(drawn.get('q1')).toBe(tree)
  expect(asked).toEqual([{ surface: drawing.surface, text: 'a **b**', columns: 48 }])
})

test('what draws as nothing stays as it is stored, for prismantis as well as for the engine', async $ => {
  const { engine, drawing, textOf, withPrismantis, asked } = markdownKit($)
  const stored = 'a\u202Eb\u200Bc\u2800\u00A0 <!-- note --> [x](https://example.com)\r\n\t*.log'
  const text = { id: 'q2', text: stored, columns: 24 }
  const plain = await prepareTexts(engine, drawing, [text])

  await prepareTexts(withPrismantis(async () => undefined), drawing, [text])

  expect(textOf(plain.get('q2'))).toBe(stored)
  expect(asked[0]?.text).toBe(stored)
})

test('a character the engine refuses is left out when the engine draws, so the pane is not blank', async ($, on) => {
  const { engine, drawing, withPrismantis, asked } = markdownKit($)
  const text = { id: 'q2', text: 'a\u0000\u0008\tb\u000B\u000C\r\nc\u000E\u001B\u001F d\u007F\u0080\u009F\u{10EEEE}e', columns: 48 }
  const ui = await drawingPane($, on).draw(48, async elements => {
    const drawn = await prepareTexts(engine, { ...drawing, elements }, [text])

    return <elements.Box>{drawn.get('q2')}</elements.Box>
  })

  await prepareTexts(withPrismantis(async () => undefined), drawing, [text])

  expect((await ui.find({ key: 'markdown-q2' }))?.props).toMatchObject({ text: 'a\tb\r\nc de' })
  expect(asked[0]?.text).toBe(text.text)
  await ui.unmount()
})

test('every text is kept under its id', async $ => {
  const { engine, drawing, textOf } = markdownKit($)
  const drawn = await prepareTexts(engine, drawing, [TEXT, { id: 'q2', text: 'x', columns: 24 }])

  expect([...drawn].map(([id, element]) => [id, textOf(element)])).toEqual([['q1', 'a **b**'], ['q2', 'x']])
})
