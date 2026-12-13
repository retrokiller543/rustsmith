import { expect, test } from 'claude-code/testing'

import { prepareTexts } from '../view/markdown'
import { markdownKit } from './markdown-kit'

const TEXT = { id: 'q1', text: 'a **b**', columns: 48 }

test('without prismantis a text is a Markdown element with the revealed text', async $ => {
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

test('prismantis answering a tree gives that tree, asked with the surface, the revealed text and the columns', async $ => {
  const { drawing, tree, withPrismantis, asked } = markdownKit($)
  const drawn = await prepareTexts(withPrismantis(async args => (asked.push(args), tree)), drawing, [TEXT])

  expect(drawn.get('q1')).toBe(tree)
  expect(asked).toEqual([{ surface: drawing.surface, text: 'a **b**', columns: 48 }])
})

test('a character that draws as nothing is spelled out, to prismantis as well as to the engine', async $ => {
  const { engine, drawing, textOf, withPrismantis, asked } = markdownKit($)
  const text = { id: 'q2', text: 'a\u202Eb', columns: 24 }
  const plain = await prepareTexts(engine, drawing, [text])

  await prepareTexts(withPrismantis(async args => (asked.push(args), undefined)), drawing, [text])

  expect(textOf(plain.get('q2'))).toBe('a⟨U+202E⟩b')
  expect(asked[0]?.text).toBe('a⟨U+202E⟩b')
})

test('every text is kept under its id', async $ => {
  const { engine, drawing } = markdownKit($)
  const drawn = await prepareTexts(engine, drawing, [TEXT, { id: 'q2', text: 'x', columns: 24 }])

  expect([...drawn.keys()]).toEqual(['q1', 'q2'])
})
