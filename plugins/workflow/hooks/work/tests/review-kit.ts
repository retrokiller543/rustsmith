import type { RenderElement } from 'claude-code'

import type { ReviewActions, ReviewView } from '../view/review'
import { planReview } from '../view/review-plan'
import type { Checkout } from '../state'
import type { Freshness, GateRecord, GateRow, GateState, Records, ReviewRecord, ReviewResult } from '../records'
import { BRANCH, fakeHost, NO_FORGE, RECORDS, TREE, type Host, type TestEngine, type TestOn } from './fixtures'
import { type Mounted, openTab, sha256, startSession } from './session-kit'

export const HEAD = '3f2c9e1'
export const LONG = 'The question text is written to the file unescaped. A newline in it breaks the format. Escape it before writing.'
export const FINDING = { id: 'GENERAL-7', by: 'rules:reviewer', status: 'fail', file: 'src/inbox/store.ts', line: 69, text: LONG }
export const KEY = `review:${TREE}:GENERAL-7:src/inbox/store.ts:69`
export const REVIEW = {
  version: 1,
  branch: BRANCH,
  head: HEAD,
  at: '2026-12-10T16:40:00Z',
  scope: 'working tree',
  verdict: 'failing',
  results: [
    { id: 'GENERAL-2', by: 'rules:reviewer', status: 'fail', file: 'src/tz.rs', line: 88, text: 'error discarded' },
    { id: 'GENERAL-18', by: 'rules:reviewer', status: 'manual', file: 'src/tz.rs', text: 'decide on a test' },
    { id: 'RUST-8', by: 'rust-core:reviewer', status: 'pass' },
  ],
  tools: [{ name: 'clippy', status: 'failed-to-run', text: 'linker error' }],
}
export const GATE = {
  version: 1,
  kind: 'code',
  branch: BRANCH,
  head: HEAD,
  at: '2026-12-10T16:55:00Z',
  issue: '#42',
  state: 'fixing',
  rows: [
    { id: 'F1', finding: 'GENERAL-2 error discarded', disposition: 'fixed', verification: 'resolved' },
    { id: 'F2', finding: 'GENERAL-18 retry untested', disposition: 'needs-decision', verification: null },
  ],
}

const DIFF = 'diff --git a/src/tz.rs b/src/tz.rs\n'
const UNTRACKED = 'src/offsets.rs\n'
const WORKTREE_GIT = {
  [TREE]: {
    'git diff HEAD --binary': { stdout: DIFF },
    'git ls-files --others --exclude-standard': { stdout: UNTRACKED },
  },
}

/** What `openReview` writes into the records: a stale fingerprint, other findings or gate rows, or none of a record when it is null, and what else the host has. */
type OpenOptions = { isStale?: boolean; results?: object[]; rows?: object[]; review?: object | null; gate?: object | null; host?: Partial<Host> }

/** A session whose worktree holds these records, and the Review tab open on it. */
export async function openReview($: TestEngine, on: TestOn, { isStale = false, results = REVIEW.results, rows = GATE.rows, review = REVIEW, gate = GATE, host = {} }: OpenOptions = {}) {
  const fingerprint = isStale ? '0000' : await sha256(DIFF + UNTRACKED)
  const trace = fakeHost(on, {
    commands: NO_FORGE,
    commandsIn: WORKTREE_GIT,
    heads: { [TREE]: HEAD },
    ...host,
    files: {
      ...(review === null ? {} : { [`${RECORDS}/review.json`]: JSON.stringify({ ...review, results, fingerprint }) }),
      ...(gate === null ? {} : { [`${RECORDS}/gate.json`]: JSON.stringify({ ...gate, rows, fingerprint }) }),
      ...host.files,
    },
  })

  await startSession($)

  return { trace, ui: await openTab($, 'review') }
}

/** A line of a review that failed, in `io.rs` at line 41, with no text unless given. */
export function result(overrides: Partial<ReviewResult> = {}): ReviewResult {
  return { id: 'GENERAL-12', by: 'rules:reviewer', status: 'fail', file: 'io.rs', line: 41, summary: '', text: '', fix: '', isFixLong: false, ...overrides }
}

/** A review of src/ made three minutes ago, as the board holds it. */
export function reviewed(results: readonly ReviewResult[], overrides: Partial<ReviewRecord & { freshness: Freshness }> = {}): NonNullable<Records['review']> {
  const at = new Date(Date.now() - 3 * 60_000).toISOString()

  return { head: HEAD, fingerprint: 'f', at, scope: 'src/', verdict: 'failing', results: [...results], failedTools: [], freshness: 'current', ...overrides }
}

/** A gate with these rows, as the board holds it. */
export function gated(rows: readonly GateRow[], state: GateState = 'fixing', overrides: Partial<GateRecord & { freshness: Freshness }> = {}): NonNullable<Records['gate']> {
  return { head: HEAD, fingerprint: 'f', tree: null, at: new Date(Date.now() - 60_000).toISOString(), kind: 'code', issue: '#59', state, rows: [...rows], freshness: 'current', digest: 'd', ...overrides }
}

/** A checkout of the board with these records, on the branch `tasks`. */
export function checkoutOf(records: Partial<Records>, overrides: Partial<Checkout> = {}): Checkout {
  return { path: '/work/app/tasks', repo: '/work/app', branch: 'tasks', head: HEAD, isCurrent: false, changed: 0, unpushed: 0, plan: null, records: { review: null, gate: null, decisions: [], ...records }, ...overrides }
}

/** The controls of a tab that do nothing but note what was pressed. */
export function noted() {
  const pressed: unknown[] = []
  const actions: ReviewActions = {
    open: key => void pressed.push(['open', key]),
    turn: (key, part) => void pressed.push(['turn', key, part]),
    answer: async key => void pressed.push(['answer', key]),
    tell: message => void pressed.push(['tell', message]),
  }

  return { actions, pressed }
}

/** What the tab is drawn from, for these checkouts, with the first finding open unless told. */
export function viewOf(checkouts: readonly Checkout[], overrides: Partial<ReviewView> = {}, columns = 48): ReviewView {
  const plan = planReview(checkouts)
  const open = plan.blocks.flatMap(({ findings }) => findings)[0]?.key ?? null

  return { plan, open, parts: {}, texts: new Map<string, RenderElement>(), waits: new Set(), unread: null, columns, ...overrides }
}

/** The text of each chip drawn on a mounted tab, in order. */
export async function chips(ui: Mounted): Promise<string[]> {
  return (await ui.findAll({ type: 'Text' })).filter(text => text.props.inverse === true).map(text => text.text.trim())
}

/** The border style of the card of each key on a mounted tab, in order: bold for the open one, round for a folded one. */
export async function bordersOf(ui: Mounted, keys: readonly string[]): Promise<unknown[]> {
  return Promise.all(keys.map(async key => (await ui.find({ key: `card-${key}` }))?.props.borderStyle))
}
