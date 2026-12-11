import { expect, test } from 'claude-code/testing'

import { plain } from '../one-line'

test('bold, emphasis around a word and code spans lose their markers', () => {
  expect(plain('**Load** on create or *mount* and _both_: `create()`')).toBe('Load on create or mount and both: create()')
})

test('identifiers and arithmetic keep their underscores and stars', () => {
  expect(plain('snake_case and a*b and 2 * 3')).toBe('snake_case and a*b and 2 * 3')
  expect(plain('a_b_c and my_var_name')).toBe('a_b_c and my_var_name')
})

test('file and identifier names with double underscores stay as written', () => {
  expect(plain('see __init__.py, __dirname and foo__bar')).toBe('see __init__.py, __dirname and foo__bar')
})
