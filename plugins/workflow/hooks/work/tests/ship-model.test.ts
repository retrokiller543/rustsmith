import { expect, test } from 'claude-code/testing'

import { blockText, bodyText, safeLine } from '../ship/model'

test('agent text is kept to one safe line', () => {
  expect(safeLine('line one\nline two')).toBe('line one line two')
  expect(safeLine('a\u0085b')).toBe('a b')
  expect(safeLine('x\u202ey\u200bz')).toBe('xyz')
  expect(safeLine('\u001b[31mred')).toBe('[31mred')
  expect(safeLine('fix <!-- hidden')).toBe('fix &lt;!-- hidden')
  expect(safeLine('  ok  ')).toBe('ok')
})

test('body text has no raw angle bracket', () => {
  expect(bodyText('a <?x <![CDATA[ <style> <!-- b')).toBe('a &lt;?x &lt;![CDATA[ &lt;style> &lt;!-- b')
  expect(bodyText('two\nlines')).toBe('two lines')
})

test('a leading block marker is written as text', () => {
  const lines: [string, string][] = [
    ['## Verification', '\\## Verification'],
    ['# h', '\\# h'],
    ['> q', '\\> q'],
    ['- item', '\\- item'],
    ['+ item', '\\+ item'],
    ['* item', '\\* item'],
    ['=== x', '\\=== x'],
    ['| a | b |', '\\| a | b |'],
    ['```js', '\\```js'],
    ['~~~', '\\~~~'],
    ['1. item', '1\\. item'],
    ['12) item', '12\\) item'],
    ['plain # text', 'plain # text'],
    ['`code` first', '`code` first'],
    ['2024 was a year', '2024 was a year'],
  ]

  expect(lines.map(([text]) => blockText(text))).toEqual(lines.map(([, escaped]) => escaped))
})
