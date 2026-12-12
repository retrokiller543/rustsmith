import { expect, test } from 'claude-code/testing'

import { isTomlProblem, parseToml, type Toml } from '../config/toml'

/** The parse of a text that must be in the subset. */
function parsed(text: string): Toml {
  const toml = parseToml(text)

  if (isTomlProblem(toml)) throw new Error(`line ${toml.line}: ${toml.problem}`)

  return toml
}

test('the example reads as its tables and values, each with its line', () => {
  const toml = parsed('version = 1\n\n[checks]\ncommit = ""                # default: none\n')

  expect(toml.get('')?.keys.get('version')).toEqual({ line: 1, value: 1 })
  expect(toml.get('checks')?.line).toBe(3)
  expect(toml.get('checks')?.keys.get('commit')).toEqual({ line: 4, value: '' })
})

test('strings, lists, integers and booleans are read, and a # inside a string is kept', () => {
  const toml = parsed("a = \"x # y\\n\\\"z\\\"\"\nb = 'c:\\d'\nc = [ \"p\", 'q' ] # tail\nd = true\ne = -12\n")
  const keys = toml.get('')?.keys

  expect(keys?.get('a')?.value).toBe('x # y\n"z"')
  expect(keys?.get('b')?.value).toBe('c:\\d')
  expect(keys?.get('c')?.value).toEqual(['p', 'q'])
  expect(keys?.get('d')?.value).toBe(true)
  expect(keys?.get('e')?.value).toBe(-12)
})

const REFUSED: [string, string, number, string][] = [
  ['an array of tables', '\n[[x]]\n', 2, 'arrays of tables'],
  ['a dotted key', 'a = 1\nb.c = 2\n', 2, 'dotted'],
  ['a dotted table', '[a.b]\n', 1, 'dotted'],
  ['a multi-line string', 'a = """\nx\n"""\n', 1, 'multi-line'],
  ['a repeated key', 'a = 1\n\n\na = 2\n', 4, 'written twice'],
  ['a repeated table', '[a]\n[a]\n', 2, 'written twice'],
  ['an unclosed quote', 'a = 1\nb = "open\n', 2, 'not closed'],
  ['an unclosed list', 'a = ["x"\n', 1, 'not closed'],
  ['a float', 'a = 1.5\n', 1, 'not a string'],
  ['text after a value', 'a = 1 2\n', 1, 'only a comment'],
  ['a key without a value', 'a\n', 1, 'needs ='],
  ['an unknown escape', 'a = "\\q"\n', 1, 'escape'],
]

for (const [name, text, line, problem] of REFUSED) {
  test(`${name} is refused with its line`, () => {
    const toml = parseToml(text)

    expect(isTomlProblem(toml) ? toml.line : null).toBe(line)
    expect(isTomlProblem(toml) ? toml.problem : '').toContain(problem)
  })
}

test('an empty text and comments alone are no tables but the root', () => {
  expect([...parsed('# nothing\n\r\n').keys()]).toEqual([''])
})
