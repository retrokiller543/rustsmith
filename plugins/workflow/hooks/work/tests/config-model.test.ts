import { expect, test } from 'claude-code/testing'

import { DEFAULT_CONFIG, isConfigError, isPlainLine, parseConfig, renderConfig, withDefaults, type Config } from '../config/model'

const CHECKED: Config = { version: 1, checks: { commit: 'just check "all" # now\n\tnext\\' } }

test('a config rendered and then parsed is the same config', () => {
  expect(parseConfig(renderConfig(CHECKED))).toEqual(CHECKED)
  expect(parseConfig(renderConfig(DEFAULT_CONFIG))).toEqual(DEFAULT_CONFIG)
})

test('the rendered file has a comment above each field', () => {
  const rows = renderConfig(CHECKED).split('\n')

  expect(rows[rows.indexOf('version = 1') - 1]).toMatch(/^# /u)
  expect(rows[rows.findIndex(row => row.startsWith('commit = ')) - 1]).toMatch(/^# /u)
})

test('a file without commit, or with an empty one, has no check', () => {
  expect(parseConfig('version = 1\n')).toEqual(DEFAULT_CONFIG)
  expect(parseConfig('version = 1\n[checks]\n')).toEqual(DEFAULT_CONFIG)
  expect(parseConfig('version = 1\n[checks]\ncommit = ""\n')).toEqual(DEFAULT_CONFIG)
})

test('an unknown key or table is named with its line', () => {
  expect(parseConfig('version = 1\n\n[checks]\ncommitt = "x"\n')).toEqual({ line: 4, problem: 'checks.committ is not a setting of the config' })
  expect(parseConfig('version = 1\nbase = "main"\n')).toEqual({ line: 2, problem: 'base is not a setting of the config' })
  expect(parseConfig('version = 1\n\n[ship]\n')).toEqual({ line: 3, problem: '[ship] is not a table of the config' })
})

test('version 2, a missing version and a commit that is not a string are refused', () => {
  const two = parseConfig('# x\nversion = 2\n')
  const none = parseConfig('[checks]\ncommit = "x"\n')
  const number = parseConfig('version = 1\n[checks]\ncommit = 3\n')

  expect(isConfigError(two) ? [two.line, two.problem] : null).toEqual([2, expect.stringContaining('version 2')])
  expect(isConfigError(none) ? none.problem : '').toContain('version is missing')
  expect(number).toEqual({ line: 3, problem: 'checks.commit must be a string' })
})

test('a file with a bad line gives no settings, and says which line', () => {
  expect(parseConfig('version = 1\n[checks]\ncommit = "a\n')).toEqual({ line: 3, problem: 'a string is not closed' })
})

test('what was given wins over what was found, and null clears the check', () => {
  expect(withDefaults({}, CHECKED)).toEqual(CHECKED)
  expect(withDefaults({ commit: 'make' }, CHECKED).checks.commit).toBe('make')
  expect(withDefaults({ commit: null }, CHECKED).checks.commit).toBeNull()
})

test('a table or key named like a member of every object is an unknown one, not a crash', () => {
  for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    expect(parseConfig(`version = 1\n[${name}]\n`)).toEqual({ line: 2, problem: `[${name}] is not a table of the config` })
    expect(parseConfig(`version = 1\n[${name}]\nx = 1\n`)).toEqual({ line: 2, problem: `[${name}] is not a table of the config` })
  }

  expect(parseConfig('version = 1\n[checks]\nconstructor = "x"\n')).toEqual({ line: 3, problem: 'checks.constructor is not a setting of the config' })
})

test('a wrong version is reported before an unknown table', () => {
  expect(parseConfig('version = 2\n[ship]\n')).toEqual({ line: 1, problem: expect.stringContaining('version 2') })
})

test('a commit of blanks is no check, whether read, given or rendered', () => {
  expect(parseConfig('version = 1\n[checks]\ncommit = " "\n')).toEqual(DEFAULT_CONFIG)
  expect(parseConfig('version = 1\n[checks]\ncommit = "  make  "\n')).toEqual({ version: 1, checks: { commit: 'make' } })
  expect(withDefaults({ commit: ' \t ' }, CHECKED).checks.commit).toBeNull()
  expect(parseConfig(renderConfig({ version: 1, checks: { commit: '   ' } }))).toEqual(DEFAULT_CONFIG)
})

test('a byte order mark and CRLF line ends do not change what a file holds', () => {
  expect(parseConfig('﻿version = 1\r\n[checks]\r\ncommit = "make test"\r\n')).toEqual({ version: 1, checks: { commit: 'make test' } })
})

test('a command is one plain line: no control, invisible, format or look-alike space character', () => {
  const unsafe = [0xad, 0x34f, 0x61c, 0x115f, 0x180e, 0x2065, 0x206a, 0x3164, 0xfe0f, 0xffa0, 0xfff9, 0xe0001, 0xe0061, 0xe0100, 0xa0, 0x2003, 0x202f, 0x3000, 0x2028, 0x2800, 0x85, 0x9, 0xa, 0x7f]

  for (const code of unsafe) expect(isPlainLine(`a${String.fromCodePoint(code)}b`)).toBe(false)

  expect(isPlainLine('make test --all "x y" # é ü 日本')).toBe(true)
})
