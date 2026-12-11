import type { CodeLines } from './model'

const NOT_COUNTED_DIRS = new Set(['docs', 'test', 'tests', '__tests__', 'spec', 'specs', '__snapshots__', 'snapshots'])
const NOT_COUNTED_NAMES = [
  /\.(md|mdx|markdown)$/i,
  /\.snap(\.new)?$/,
  /\.stderr$/,
  /\.(test|spec)\.[^.]+$/,
  /_(test|spec)\.[^.]+$/,
  /^test_.*\.py$/,
  /^tests?\.rs$/,
  /\.lockb?$/,
]
const LOCKFILES = new Set(['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'go.sum'])
const BRACED_RENAME = /\{[^{}]* => ([^{}]*)\}/
const ARROW = ' => '

export function newPath(field: string): string {
  if (BRACED_RENAME.test(field)) return field.replace(BRACED_RENAME, '$1').replaceAll('//', '/')

  const arrow = field.indexOf(ARROW)

  return arrow === -1 ? field : field.slice(arrow + ARROW.length)
}

export function isCounted(path: string): boolean {
  const segments = path.split('/')
  const name = segments[segments.length - 1]
  const dirs = segments.slice(0, -1)

  if (dirs.some(dir => NOT_COUNTED_DIRS.has(dir))) return false

  if (NOT_COUNTED_NAMES.some(pattern => pattern.test(name))) return false

  return !LOCKFILES.has(name)
}

export function countCodeLines(numstat: string): CodeLines {
  const total: CodeLines = { added: 0, deleted: 0, files: 0 }
  const rows = numstat.split('\n').filter(row => row !== '')

  for (const row of rows) {
    const [added, deleted, ...rest] = row.split('\t')
    const path = newPath(rest.join('\t'))

    if (added === '-' || !isCounted(path)) continue

    total.added += Number(added)
    total.deleted += Number(deleted)
    total.files += 1
  }

  return total
}
