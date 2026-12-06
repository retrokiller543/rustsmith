import type { EngineInterface } from 'claude-code'

import type { Ledger, WatchRequest } from './model'

const DIR = 'workflow-watch'
const LEDGER_SUFFIX = '.events.json'

/** Where this session's watch request and the watcher's ledger are kept. */
export type WatchPaths = { request: string; ledger: string }

export async function watchPaths($: EngineInterface): Promise<WatchPaths> {
  const configured = await $.env.get('CLAUDE_CONFIG_DIR')
  const home = await $.env.get('HOME')
  const base = configured ?? `${home ?? ''}/.claude`
  const stem = `${base}/${DIR}/${await $.session.id()}`

  return { request: `${stem}.json`, ledger: `${stem}${LEDGER_SUFFIX}` }
}

async function readJson($: EngineInterface, path: string): Promise<unknown> {
  try {
    return JSON.parse(await $.fs.read(path)) as unknown
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export async function readRequest($: EngineInterface, path: string): Promise<WatchRequest | null> {
  const raw = await readJson($, path)

  if (!isRecord(raw) || !Number.isInteger(raw.number) || typeof raw.branch !== 'string') return null

  return {
    number: raw.number as number,
    branch: raw.branch,
    worktree: typeof raw.worktree === 'string' ? raw.worktree : '',
    repo: typeof raw.repo === 'string' ? raw.repo : '',
    handledThrough: typeof raw.handledThrough === 'number' ? raw.handledThrough : 0,
    pending: Array.isArray(raw.pending) ? raw.pending : [],
  }
}

export async function readLedger($: EngineInterface, path: string, number: number): Promise<Ledger | null> {
  const raw = await readJson($, path)

  return isRecord(raw) && raw.number === number && Array.isArray(raw.seen) ? (raw as Ledger) : null
}

export async function writeLedger($: EngineInterface, path: string, ledger: Ledger) {
  await $.fs.write(path, `${JSON.stringify(ledger, null, 2)}\n`)
}

export async function removeLedger($: EngineInterface, path: string) {
  await $.fs.remove(path).catch(() => undefined)
}
