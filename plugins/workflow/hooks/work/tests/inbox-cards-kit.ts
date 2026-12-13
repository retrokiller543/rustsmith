import { GATE_RECORD, gateDigestsKey } from '../gate/digest'
import { gateKey } from '../decisions'
import { consentsKey } from '../items/consent'
import { itemsKey } from '../items/registry'
import { reviewsKey } from '../items/review'
import { BRANCH, fakeHost, lines, PANE, REQUEST, ROOT, TREE, type Host, type TestEngine, type TestOn } from './fixtures'
import { ask, manualKey, openInbox } from './inbox-kit'
import { DRAFT, GIT, PLAN, planItem, readyKey, SLUG } from './items-kit'
import { sha256, startSession } from './session-kit'

const OLD = '2026-12-01-old'
const REPO_ROWS = [{ id: 'F2', finding: 'GENERAL-2 error of flush() dropped', disposition: 'open', verification: null }]
const TREE_ROWS = [{ id: 'F1', rule: 'GENERAL-4', file: 'src/io.rs', line: 41, finding: 'handle leaks', disposition: 'needs-decision', verification: null }]
const FINDING = 'decide whether the retry path needs a test'
const PLAN_QUESTION = '**Load on create?** (user) The plan loads on `create`.'

export const CONSENT_DETAIL = 'Deletes **nothing**; `feat/old` stays.'
export const HELD_DRAFT = 'Renamed in the *next* push.\n\n- and the tests'
export const CONTEXT = 'It names the zone.\n\n- `--tz` is shorter'
export const QUESTION_KEY = `q:${TREE}:Q1`
export const PLAN_QUESTION_KEY = `p:${TREE}:2026-12-05-tz:${PLAN_QUESTION}`
export const GATE_ROW_KEY = `g:${TREE}:${gateKey('F1', 'handle leaks')}`
export const MANUAL_KEY = manualKey('GENERAL-18', 'src/tz.rs', FINDING, 7)
export const CONSENT_KEY = `c:${ROOT}:give-up:plan:${OLD}:then`
export const HANDOFF_KEY = `h:plan:${OLD}:then`
export const HELD_KEY = 'a:12:reply:rename it'

function gateOf(state: string, rows: readonly object[]): string {
  return JSON.stringify({ version: 1, kind: 'code', head: 'abc', fingerprint: 'f', at: '2026-12-10T16:55:00Z', state, rows })
}

/** A host on which one item of every kind waits: a question asked in the session is added by `everyKind`. */
async function everyKindHost(): Promise<Host> {
  const open = gateOf('ledger', TREE_ROWS)
  const blocked = gateOf('blocked', REPO_ROWS)
  const review = { version: 1, head: 'abc', fingerprint: 'f', at: '2026-12-10T16:40:00Z', scope: 'working tree', verdict: 'failing', results: [{ id: 'GENERAL-18', by: 'rules:reviewer', status: 'manual', file: 'src/tz.rs', line: 7, text: FINDING }] }
  const watch = {
    pulls: [{ number: 12, branch: BRANCH, worktree: TREE }],
    handledThrough: 0,
    pending: [{ number: 12, id: 'inline:9', kind: 'reply', summary: 'rename it', draft: HELD_DRAFT }],
    done: [{ number: 12, kind: 'fix', summary: 'typo fixed', url: 'https://github.com/acme/app/pull/12#r9', at: 'then' }],
  }
  const consent = { repo: ROOT, kind: 'give-up', id: `plan:${OLD}`, owner: 's1', asker: 's1', approvedAt: null, askedAt: 'then', title: 'Give up old', detail: CONSENT_DETAIL, answer: null }
  const items = [planItem({ approved: null }), planItem({ slug: OLD, handedOffAt: 'then', handoff: '#11 holds **T1**' })]
  const gates = [
    { key: GATE_RECORD, branch: BRANCH, digest: await sha256(open) },
    { key: GATE_RECORD, branch: 'main', digest: await sha256(blocked) },
  ]

  return {
    commands: GIT,
    plans: { '2026-12-05-tz': lines('# Offsets', '', `**Branch:** ${BRANCH}`, '', '## Open questions', '', `- ${PLAN_QUESTION}`, '', '## Tasks', '', '- [ ] **T1 — parse**') },
    files: {
      [`${TREE}/.tasks/feat+42-tz/review.json`]: JSON.stringify(review),
      [`${TREE}/.tasks/feat+42-tz/gate.json`]: open,
      [`${ROOT}/.tasks/main/gate.json`]: blocked,
      [REQUEST]: JSON.stringify(watch),
      [DRAFT]: PLAN,
    },
    store: {
      [gateDigestsKey(ROOT)]: { version: 1, gates },
      [consentsKey(ROOT)]: { version: 1, consents: [consent] },
      [itemsKey(ROOT)]: { version: 1, items },
      [reviewsKey(ROOT)]: { version: 1, reviews: [{ slug: SLUG, digest: await sha256(PLAN), text: PLAN, stacks: planItem().stacks, answer: null, isWithdrawn: false }] },
    },
  }
}

/** A session with one item of every kind waiting, and the tab open on them; the host and the key of the plan's item. */
export async function everyKind($: TestEngine, on: TestOn) {
  const trace = fakeHost(on, await everyKindHost())

  await startSession($)
  await ask($, 'Name the flag?', { worktree: TREE, context: CONTEXT, options: [{ label: '--tz', detail: 'shorter', recommended: true }, '--zone'] })

  return { trace, ui: await openInbox($), planKey: await readyKey() }
}

/** The Needs you tab as a pane `columns` wide, with the keyboard or without. */
export async function mountInbox($: TestEngine, { columns = 60, isFocused = false }: { columns?: number; isFocused?: boolean }) {
  return $.ui.mount({ ...PANE, requestId: 'workflow-inbox', props: { ...PANE.props, title: 'Needs you', bodyColumns: columns, isFocused } })
}

/** Holds a value of the mod's `$.state` as an earlier version or another run of the mod left it. */
export function stateHolds(on: TestOn, key: 'focus' | 'expanded' | 'drafts', value: unknown) {
  let held = value
  let version = 1

  on('state.get', { plugin: 'workflow', key } as object, () => ({ value: { value: held as never, version } }))
  on('state.set', { plugin: 'workflow', key } as object, (_: unknown, e: { value: unknown }) => {
    version += 1
    held = e.value

    return { value: { isSet: true as const, version } }
  })
}
