import { mock } from 'claude-code/testing'

import type { Activity, Ledger } from '../watch/model'
import type { Host, Reply, TestEngine, TestOn, Trace } from './fixtures'
import { BRANCH, fakeHost, LEDGER, REQUEST, TREE } from './fixtures'
import { openSidebar, runWork, startSession } from './session-kit'

/** How often the mod's timer refreshes the local state, and with it the watch. */
const TICK_MS = 15_000

/** The replies of the fake host for one read of the forge. */
export type Answers = Record<string, Reply>

/** What a test reads of an event in the ledger, whatever its kind. */
export type AnyEvent = Record<string, unknown> & { kind: string; number: number; failing?: string[]; items?: Activity[] }

/** What a watch starts from: the pull request as the ledger knew it, and files that replace the request or the ledger, null for none. */
export type Start = { seen?: object; request?: string; ledger?: string | null }

/** What a watch left behind: its ledger, the events and items in it, the commands it ran, what the sidebar showed last, and the host's trace. */
export type Watched = { ledger: Ledger; events: AnyEvent[]; items: Activity[]; calls: string[]; shown: string; trace: Trace }

/** A running watch: the host's trace, the commands it ran, one tick of the mod's timer, a change on the forge that the next check finds, and such a change with the tick that finds it. */
export type Watch = { trace: Trace; calls: string[]; tick: () => Promise<void>; change: (answers: Answers) => void; find: (answers: Answers) => Promise<void> }

/** What a fake Forgejo server answers for one pull request; each field replaces the quiet default. */
export type Story = {
  pull?: Record<string, unknown>
  status?: Record<string, unknown>
  comments?: unknown[]
  reviews?: unknown[]
  inline?: unknown[]
}

export const GITHUB_API = 'gh api --hostname github.com --paginate --slurp repos/team/app'
export const GITHUB_PEOPLE = 'gh api --hostname github.com repos/team/app/collaborators'
export const THREADS = 'gh api graphql --hostname github.com --paginate --slurp'
export const TIP = 'gh api graphql --hostname github.com -f query='
export const FORGEJO_API = 'tea api --login Home repos/team/app'
/** The login both fake forges have signed in. */
export const ACCOUNT = 'me'
/** A `handledThrough` of zero on the one pull request of the test worktree, as the skill writes it. */
export const REQUEST_FILE = JSON.stringify({ number: 12, branch: BRANCH, worktree: TREE, handledThrough: 0, pending: [] })

const VIEW = { state: 'OPEN', isDraft: false, updatedAt: 'T1', commit: 'c1', base: 'master', checks: ['SUCCESS'], named: [] }
const EMPTY: Reply = { stdout: '[[]]' }
const KNOWN = {
  number: 12,
  seen: [],
  state: 'open',
  ci: 'running',
  commit: 'c1',
  failing: [],
  isConflicted: false,
  base: 'master',
  baseCommit: 'm1',
  updatedAt: 'T0',
  checkedAt: 0,
  readAt: 0,
}

export function json(value: unknown): Reply {
  return { stdout: JSON.stringify(value) }
}

/** GitHub posts as `gh api --paginate --slurp` prints them: a list of pages. */
export function pages(...posts: object[]): Reply {
  return json([posts])
}

/** GitHub's answer about the base branch: its newest commit, empty for a branch that is gone, and the login in use. */
export function tip(commit: string, login: string | null = ACCOUNT): Reply {
  const baseRef = commit === '' ? null : { target: { oid: commit } }

  return json({ data: { viewer: login === null ? null : { login }, repository: { pullRequest: { baseRef } } } })
}

/** GitHub's answer about what one person may do in the repository. */
export function gitHubPermission(login: string, permission: string): Answers {
  return { [`${GITHUB_PEOPLE}/${login}/permission`]: json({ permission }) }
}

/** GitHub's answers for pull request 12: `view` replaces fields of a quiet one, with the newest commit of its base as `baseCommit`. */
export function gitHubAnswers({ baseCommit = 'm1', ...view }: Record<string, unknown> & { baseCommit?: string } = {}, extra: Answers = {}): Answers {
  return {
    'git remote get-url origin': { stdout: 'git@github.com:team/app.git\n' },
    'gh pr list': { stdout: '[]' },
    'gh pr view 12': json({ ...VIEW, ...view }),
    [TIP]: tip(baseCommit),
    [`${GITHUB_API}/issues/12/comments`]: EMPTY,
    [`${GITHUB_API}/pulls/12/comments`]: EMPTY,
    [`${GITHUB_API}/pulls/12/reviews`]: EMPTY,
    ...extra,
  }
}

/** The same for a Forgejo server; the inline comments are those of review 40. */
export function forgejoAnswers(story: Story = {}, extra: Answers = {}): Answers {
  return {
    'git remote get-url origin': { stdout: 'https://git.example.org/team/app.git\n' },
    'gh auth status': { exitCode: 1 },
    'tea logins list': json([{ name: 'Home', url: 'https://git.example.org', user: ACCOUNT }]),
    [`${FORGEJO_API}/pulls?`]: json([]),
    [`${FORGEJO_API}/pulls/12/reviews/40/comments`]: json(story.inline ?? []),
    [`${FORGEJO_API}/pulls/12/reviews?`]: json(story.reviews ?? []),
    [`${FORGEJO_API}/pulls/12`]: json({ number: 12, state: 'open', head: { ref: BRANCH, sha: 'c1' }, ...story.pull }),
    [`${FORGEJO_API}/issues/12/comments?`]: json(story.comments ?? []),
    [`${FORGEJO_API}/commits/`]: json(story.status ?? { state: 'success', total_count: 0, statuses: [] }),
    ...extra,
  }
}

/** What the host holds at a path, read as JSON. */
export function held(trace: Trace, path: string) {
  return JSON.parse(trace.files.get(path) ?? '{}')
}

/** Makes every pull request in the ledger due again, as if the time between two checks had passed. */
export function age(trace: Trace) {
  const ledger = held(trace, LEDGER)

  trace.files.set(LEDGER, JSON.stringify({ ...ledger, pulls: ledger.pulls.map((pull: object) => ({ ...pull, checkedAt: 0 })) }))
}

/** The texts the sidebar draws after one refresh, one per line. */
export async function refresh($: TestEngine): Promise<string> {
  const ui = await openSidebar($)
  const shown = (await ui.findAll({ type: 'Text' })).map(text => text.text).join('\n')

  await ui.unmount()

  return shown
}

/** Starts a session that watches a quiet pull request, on a clock the test moves. */
export async function watching($: TestEngine, on: TestOn, extra: Partial<Host> = {}): Promise<Watch> {
  const clock = mock.clock(on)
  const calls: string[] = []
  const host: Host = { commands: gitHubAnswers(), files: { [REQUEST]: REQUEST_FILE }, isClockHeld: true, ...extra }
  const trace = fakeHost(on, host, calls)
  const tick = () => clock.advance(TICK_MS)
  const change = (answers: Answers) => {
    host.commands = answers
    age(trace)
  }

  await startSession($)
  await runWork($, '')

  return {
    trace,
    calls,
    tick,
    change,
    find: async answers => {
      change(answers)
      await tick()
    },
  }
}

/** Watches pull request 12 and checks it once for each entry of `polls`, with those answers. A start of the session makes each check and `/work` waits for it: a check that `/work` makes itself cannot submit a prompt. */
export async function watched($: TestEngine, on: TestOn, polls: Answers[], start: Start = {}): Promise<Watched> {
  const calls: string[] = []
  const ledger = start.ledger === undefined ? JSON.stringify({ seq: 0, wokeThrough: 0, pulls: [{ ...KNOWN, ...start.seen }], events: [] }) : start.ledger
  const files = { [REQUEST]: start.request ?? REQUEST_FILE, ...(ledger === null ? {} : { [LEDGER]: ledger }) }
  const host: Host = { commands: polls[0] ?? {}, files }
  const trace = fakeHost(on, host, calls)
  let shown = ''

  for (const [index, answers] of polls.entries()) {
    host.commands = answers

    if (index > 0) age(trace)

    await startSession($)
    shown = await refresh($)
  }

  const written = held(trace, LEDGER)
  const events: AnyEvent[] = written.events ?? []

  return { ledger: written, events, items: events.flatMap(event => event.items ?? []), calls, shown, trace }
}
