import { gateDigestsKey } from '../gate/digest'
import { gateKey } from '../decisions'
import { consentsKey } from '../items/consent'
import { itemsKey } from '../items/registry'
import { reviewsKey } from '../items/review'
import { BRANCH, lines, REQUEST, ROOT, TREE, type Host, type TestEngine, type TestOn, RECORDS } from './fixtures'
import { gateDigest, gateText, row } from './gate-kit'
import { askedTab, type InboxSize, manualKey, request } from './inbox-kit'
import { DRAFT, GIT, PLAN, planItem, readyKey, SLUG } from './items-kit'
import { manualReview } from './remembered-kit'
import { sha256 } from './session-kit'

const OLD = '2026-12-01-old'
const REPO_ROWS = [row({ id: 'F2', finding: 'GENERAL-2 error of flush() dropped', disposition: 'open' })]
const TREE_ROWS = [row({ rule: 'GENERAL-4', file: 'src/io.rs', line: 41, finding: 'handle leaks', disposition: 'needs-decision' })]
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
/** A plan that was handed over for review, whose notice in Needs you has the key `HANDOFF_KEY`. */
export const HANDED_OVER = planItem({ slug: OLD, handedOffAt: 'then', handoff: '#11 holds **T1**' })
export const HANDOFF_KEY = `h:plan:${OLD}:then`
export const HELD = { number: 12, id: 'inline:9', kind: 'reply', summary: 'rename it', draft: HELD_DRAFT }

/** The key of the Needs you item of an entry of `pending`: what its line names and the digest of everything it holds. */
export async function heldKey({ number, id, kind, summary, draft, files }: { number: number; id?: string; kind: string; summary: string; draft?: string; files?: string[] }): Promise<string> {
  return `a:${number}:${kind}:${summary}:${await sha256(JSON.stringify([number, id, kind, summary, draft, files]))}`
}

/** A host on which one item of every kind waits: a question asked in the session is added by `everyKind`. */
async function everyKindHost(): Promise<Host> {
  const open = gateText(TREE_ROWS)
  const blocked = gateText(REPO_ROWS, 'blocked')
  const done = [{ number: 12, kind: 'fix', summary: 'typo fixed', url: 'https://github.com/acme/app/pull/12#r9', at: 'then' }]
  const consent = { repo: ROOT, kind: 'give-up', id: `plan:${OLD}`, owner: 's1', asker: 's1', approvedAt: null, askedAt: 'then', title: 'Give up old', detail: CONSENT_DETAIL, answer: null }
  const items = [planItem({ approved: null }), HANDED_OVER]
  const gates = [await gateDigest(open), await gateDigest(blocked, 'main')]

  return {
    commands: GIT,
    plans: { '2026-12-05-tz': lines('# Offsets', '', `**Branch:** ${BRANCH}`, '', '## Open questions', '', `- ${PLAN_QUESTION}`, '', '## Tasks', '', '- [ ] **T1 — parse**') },
    files: {
      [`${RECORDS}/review.json`]: JSON.stringify(manualReview(FINDING, 7)),
      [`${RECORDS}/gate.json`]: open,
      [`${ROOT}/.tasks/main/gate.json`]: blocked,
      [REQUEST]: request(done, [HELD]),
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

/** A session with one item of every kind waiting, and the tab open on them in a pane of `size`; the host and the key of the plan's item. */
export async function everyKind($: TestEngine, on: TestOn, size: InboxSize = {}) {
  const question = { worktree: TREE, context: CONTEXT, options: [{ label: '--tz', detail: 'shorter', recommended: true }, '--zone'] }
  const tab = await askedTab($, on, [['Name the flag?', question]], { ...size, host: await everyKindHost() })

  return { ...tab, planKey: await readyKey() }
}

/** Holds a value of the mod's `$.state` as an earlier version or another run of the mod left it; `kept` is the last one written. The tab is not told of a change to it, so a test opens it again. */
export function stateHolds(on: TestOn, key: 'focus' | 'expanded' | 'parts' | 'source' | 'drafts' | 'seen' | 'seat' | 'tab' | 'seatFrom', value: unknown): { kept: unknown } {
  const store = { kept: value }
  let version = 1

  on('state.get', { plugin: 'workflow', key } as object, () => ({ value: { value: store.kept as never, version } }))
  on('state.set', { plugin: 'workflow', key } as object, (_: unknown, e: { value: unknown }) => {
    version += 1
    store.kept = e.value

    return { value: { isSet: true as const, version } }
  })

  return store
}

/** Follows what the mod stores about the notices seen; `kept` is the last value written. */
export function seenStore(on: TestOn): { kept: unknown } {
  const store: { kept: unknown } = { kept: undefined }

  on('state.set', { key: 'seen' }, (_, e, next) => {
    store.kept = e.value

    return next(e)
  })

  return store
}
