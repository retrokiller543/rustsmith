import type { EngineInterface } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { excerptOf } from '../findings/excerpt'

const TREE = '/w/tree'
const SOURCE = Array.from({ length: 20 }, (_, index) => `line ${index + 1}`).join('\n')

/** What the stub disk holds: files by real path, the links to their real paths, sizes that differ from the text's, and paths that cannot be read. */
type Disk = { files?: Record<string, string>; links?: Record<string, string>; sizes?: Record<string, number>; unreadable?: string[] }

/** The part of the engine an excerpt uses, over `disk`; `reads` lists the files it was asked to read. */
function stub({ files = { [`${TREE}/src/tz.rs`]: SOURCE }, links = {}, sizes = {}, unreadable = [] }: Disk) {
  const reads: string[] = []
  const realOf = (path: string) => links[path] ?? path
  const stat = async (path: string) => {
    const real = realOf(path)

    if (path !== TREE && files[real] === undefined) throw new Error(`stat ${path} failed: ENOENT`)

    return { kind: path === TREE ? 'dir' : 'file', size: sizes[real] ?? files[real]?.length ?? 0, mtimeMs: 0, isLink: real !== path, realPath: real }
  }
  const read = async (path: string) => {
    reads.push(path)

    if (unreadable.includes(path)) throw new Error(`read ${path} failed: EBUSY`)

    return files[path] ?? ''
  }

  return { $: { fs: { stat, read } } as unknown as EngineInterface, reads }
}

function around(file: string, line: number | null, disk: Disk = {}) {
  return excerptOf(stub(disk).$, TREE, file, line)
}

test('an excerpt is the three lines each side of the finding, numbered from the first', async () => {
  expect(await around('src/tz.rs', 10)).toEqual({ kind: 'lines', start: 7, text: 'line 7\nline 8\nline 9\nline 10\nline 11\nline 12\nline 13' })
})

test('an excerpt near the ends of a file keeps to the lines there are', async () => {
  expect(await around('src/tz.rs', 2)).toEqual({ kind: 'lines', start: 1, text: 'line 1\nline 2\nline 3\nline 4\nline 5' })
  expect(await around('src/tz.rs', 20)).toEqual({ kind: 'lines', start: 17, text: 'line 17\nline 18\nline 19\nline 20' })
})

test('a line past the end of the file says how long the file is', async () => {
  expect(await around('src/tz.rs', 21)).toEqual({ kind: 'none', reason: 'the file has 20 lines, so line 21 is past its end' })
})

test('a finding without a line has no excerpt', async () => {
  expect(await around('src/tz.rs', null)).toEqual({ kind: 'none', reason: 'the finding names no line' })
})

test('a path that is absolute, or leaves the worktree, is refused', async () => {
  const absolute = `${TREE}/src/tz.rs`
  const outside = await around('../other/secret.txt', 1, { files: { '/w/other/secret.txt': 'secret' } })
  const climbing = await around('src/../../x/y.txt', 1, { files: { '/w/x/y.txt': 'secret' } })

  expect(await around(absolute, 10)).toEqual({ kind: 'none', reason: `${absolute} is not a path inside the worktree` })
  expect(outside).toEqual({ kind: 'none', reason: '../other/secret.txt is not a path inside the worktree' })
  expect(climbing).toEqual({ kind: 'none', reason: 'src/../../x/y.txt is not a path inside the worktree' })
})

test('a link inside the worktree that leads out of it is refused', async () => {
  const secret = '/home/me/.ssh/key'
  const { $, reads } = stub({ links: { [`${TREE}/src/key`]: secret }, files: { [secret]: 'private' } })
  const result = await excerptOf($, TREE, 'src/key', 1)

  expect(result).toEqual({ kind: 'none', reason: 'src/key is a link that leads out of the worktree' })
  expect(reads).toEqual([])
})

test('a link that stays inside the worktree is followed', async () => {
  const result = await around('src/alias.rs', 1, { links: { [`${TREE}/src/alias.rs`]: `${TREE}/src/tz.rs` }, files: { [`${TREE}/src/tz.rs`]: SOURCE } })

  expect(result).toEqual({ kind: 'lines', start: 1, text: 'line 1\nline 2\nline 3\nline 4' })
})

test('a file over 1 MB is not read, and the reason says so', async () => {
  const { $, reads } = stub({ sizes: { [`${TREE}/src/tz.rs`]: 1_000_001 } })
  const result = await excerptOf($, TREE, 'src/tz.rs', 10)

  expect(result).toEqual({ kind: 'none', reason: 'src/tz.rs is over 1 MB, which is too large to show' })
  expect(reads).toEqual([])
})

test('a file that is gone says it is not in the worktree', async () => {
  expect(await around('src/gone.rs', 1)).toEqual({ kind: 'none', reason: 'src/gone.rs is not in the worktree' })
})

test('a file that cannot be read gives the engine\'s reason', async () => {
  const result = await around('src/tz.rs', 1, { unreadable: [`${TREE}/src/tz.rs`] })

  expect(result).toEqual({ kind: 'none', reason: `src/tz.rs could not be read: read ${TREE}/src/tz.rs failed: EBUSY` })
})

test('an empty file has no lines, so a finding at its line 1 is past its end', async () => {
  const empty = await around('src/tz.rs', 1, { files: { [`${TREE}/src/tz.rs`]: '' } })

  expect(empty).toEqual({ kind: 'none', reason: 'the file has 0 lines, so line 1 is past its end' })
})
