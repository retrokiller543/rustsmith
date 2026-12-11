import { expect, test } from 'claude-code/testing'

import { countCodeLines, isCounted, newPath } from '../ship/lines'

test('renamed paths resolve to the new path', () => {
  expect(newPath('src/a.ts')).toBe('src/a.ts')
  expect(newPath('old.ts => new.ts')).toBe('new.ts')
  expect(newPath('src/{old => new}/a.ts')).toBe('src/new/a.ts')
  expect(newPath('src/{ => sub}/a.ts')).toBe('src/sub/a.ts')
  expect(newPath('src/{sub => }/a.ts')).toBe('src/a.ts')
})

const COUNTED: [string, boolean][] = [
  ['src/sync.rs', true],
  ['src/latest.rs', true],
  ['src/contest/mod.rs', true],
  ['src/testing.ts', true],
  ['documentation/x.ts', true],
  ['README.md', false],
  ['CHANGELOG.mdx', false],
  ['docs/guide.txt', false],
  ['plugins/x/docs/a.ts', false],
  ['tests/api.rs', false],
  ['src/__tests__/a.ts', false],
  ['hooks/work/tests/fixtures.ts', false],
  ['spec/models/user_spec.rb', false],
  ['src/a.test.ts', false],
  ['src/a.spec.tsx', false],
  ['pkg/a_test.go', false],
  ['src/sync/tests.rs', false],
  ['test_api.py', false],
  ['src/__snapshots__/a.test.ts.snap', false],
  ['src/x.snap', false],
  ['ui/bad_borrow.stderr', false],
  ['Cargo.lock', false],
  ['yarn.lock', false],
  ['bun.lockb', false],
  ['package-lock.json', false],
  ['pnpm-lock.yaml', false],
  ['go.sum', false],
]

test('what counts as code', () => {
  for (const [path, expected] of COUNTED) {
    const result = isCounted(path)

    expect(result).toBe(expected)
  }
})

test('numstat is summed over code files only', () => {
  const numstat = '10\t2\tsrc/a.ts\n5\t0\tREADME.md\n-\t-\tlogo.png\n3\t3\tsrc/{old => new}/b.ts\n7\t1\tCargo.lock\n'

  const result = countCodeLines(numstat)

  expect(result).toEqual({ added: 13, deleted: 5, files: 2 })
  expect(countCodeLines('')).toEqual({ added: 0, deleted: 0, files: 0 })
})
