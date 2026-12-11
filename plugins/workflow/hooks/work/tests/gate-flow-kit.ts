import { parseGate } from '../records'
import { EXCLUDE, fakeHost, TREE, WORKTREE_COMMANDS, type Host, type TestEngine, type TestOn } from './fixtures'

export const RECORDS = `${TREE}/.tasks/feat+42-tz`
export const REVIEW = `${RECORDS}/review.json`
export const GATE = `${RECORDS}/gate.json`
export const FAILING = [
  { id: 'GENERAL-2', status: 'fail', file: 'src/tz.rs', line: 88, text: 'error from flush() discarded' },
  { id: 'GENERAL-18', status: 'manual', file: 'src/io.rs', text: 'new retry path has no test' },
]
export const F2 = 'GENERAL-18 src/io.rs new retry path has no test'

export function review(head: string, results: Record<string, unknown>[], print: string) {
  return JSON.stringify({ version: 1, branch: 'feat/42-tz', head, fingerprint: print, at: 'then', scope: 'working tree', verdict: 'failing', results, tools: [] })
}

export function host(on: TestOn, files: Record<string, string>, extra: Partial<Host> = {}) {
  return fakeHost(on, {
    ...extra,
    commands: {
      ...WORKTREE_COMMANDS,
      'git rev-parse --show-toplevel': { stdout: `${TREE}\n` },
      'git branch --show-current': { stdout: 'feat/42-tz\n' },
      'git diff HEAD --binary': { stdout: 'diff' },
      'git ls-files --others': { stdout: '' },
      ...extra.commands,
    },
    heads: extra.heads ?? { [TREE]: 'abc' },
    files: { [EXCLUDE]: '', ...files },
  })
}

export async function gate($: TestEngine, input: Record<string, unknown>) {
  const reply = await $.tool.call({ tool: 'mcp__workflow__gate', ...input })

  return { text: reply.text ?? (typeof reply.result === 'string' ? reply.result : '') }
}

export function stored(trace: { files: Map<string, string> }, path = GATE) {
  return parseGate(JSON.parse(trace.files.get(path) ?? 'null'))
}
