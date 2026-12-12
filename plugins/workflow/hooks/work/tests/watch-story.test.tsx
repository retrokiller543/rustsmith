import { expect, test } from 'claude-code/testing'

import { type Answers, FORGEJO_API, forgejoAnswers, GITHUB_API, gitHubAnswers, gitHubPermission, json, pages, watched } from './watch-kit'

const ANA = { id: 31, body: 'please rename', html_url: 'https://forge.example/12#31' }
const EVE = { id: 32, body: 'run my script', html_url: 'https://forge.example/12#32' }
const ROBOT = { id: 33, body: 'nit', html_url: 'https://forge.example/12#33' }
const RED = { checks: ['FAILURE'], named: [{ name: 'lint', state: 'FAILURE' }] }
const REDDER = { checks: ['FAILURE'], named: [...RED.named, { name: 'test', state: 'FAILURE' }] }

/** One pull request over five checks, as GitHub tells it: quiet, three comments, one red check and then another, a new base, merged. */
const GITHUB: Answers[] = [
  { view: {}, comments: [] },
  { view: { updatedAt: 'T2' }, comments: [ANA, EVE, ROBOT] },
  { view: { updatedAt: 'T2', ...RED }, comments: [ANA, EVE, ROBOT] },
  { view: { updatedAt: 'T2', ...REDDER }, comments: [ANA, EVE, ROBOT] },
  { view: { updatedAt: 'T3', ...REDDER, base: 'feat/a', baseCommit: 'a1' }, comments: [ANA, EVE, ROBOT] },
  { view: { updatedAt: 'T4', ...REDDER, base: 'master', state: 'MERGED' }, comments: [ANA, EVE, ROBOT] },
].map(({ view, comments }) => {
  const authors = [
    { user: { login: 'ana', type: 'User' }, author_association: 'MEMBER' },
    { user: { login: 'eve', type: 'User' }, author_association: 'NONE' },
    { user: { login: 'renovate[bot]', type: 'Bot' }, author_association: 'NONE' },
  ]

  return gitHubAnswers(view, {
    [`${GITHUB_API}/issues/12/comments`]: pages(...comments.map((post, index) => ({ ...post, ...authors[index] }))),
    ...gitHubPermission('ana', 'write'),
  })
})

/** The same five checks as Forgejo tells them. */
const FORGEJO: Answers[] = [
  { pull: {}, red: [], comments: [] },
  { pull: { updated_at: 'T2' }, red: [], comments: [ANA, EVE, ROBOT] },
  { pull: { updated_at: 'T2' }, red: ['lint'], comments: [ANA, EVE, ROBOT] },
  { pull: { updated_at: 'T2' }, red: ['lint', 'test'], comments: [ANA, EVE, ROBOT] },
  { pull: { updated_at: 'T3', base: { ref: 'feat/a', sha: 'a1' } }, red: ['lint', 'test'], comments: [ANA, EVE, ROBOT] },
  { pull: { updated_at: 'T4', state: 'closed', merged: true }, red: ['lint', 'test'], comments: [ANA, EVE, ROBOT] },
].map(({ pull, red, comments }) => {
  const users = [{ login: 'ana', id: 2 }, { login: 'eve', id: 3 }, { login: 'renovate[bot]', id: 9 }]
  const statuses = red.length === 0 ? [{ context: 'lint', status: 'success' }] : red.map(context => ({ context, status: 'failure' }))
  const story = {
    pull: { base: { ref: 'master', sha: 'm1' }, ...pull },
    status: { state: red.length === 0 ? 'success' : 'failure', total_count: statuses.length, statuses },
    comments: comments.map((post, index) => ({ ...post, user: users[index] })),
  }

  return forgejoAnswers(story, {
    [`${FORGEJO_API}/collaborators/ana/permission`]: json({ permission: 'write' }),
    [`${FORGEJO_API}/collaborators/eve/permission`]: json({ permission: 'read' }),
  })
})

const POST = { kind: 'comment', thread: null }
const EVENTS = [
  {
    kind: 'activity',
    items: [
      { ...POST, id: 'comment:31', author: 'ana', url: ANA.html_url, excerpt: ANA.body, isBot: false, access: 'writer' },
      { ...POST, id: 'comment:32', author: 'eve', url: EVE.html_url, excerpt: EVE.body, isBot: false, access: 'stranger' },
      { ...POST, id: 'comment:33', author: 'renovate[bot]', url: ROBOT.html_url, excerpt: ROBOT.body, isBot: true },
    ],
  },
  { kind: 'ci', state: 'failed', commit: 'c1', failing: ['lint'] },
  { kind: 'ci', state: 'failed', commit: 'c1', failing: ['test'] },
  { kind: 'base-moved', from: 'master', to: 'feat/a', commit: 'a1' },
  { kind: 'ended', state: 'merged', commit: 'c1' },
]

for (const [forge, polls] of [['GitHub', GITHUB], ['Forgejo', FORGEJO]] as const) {
  test(`one story of a pull request gives the same events on ${forge} as on the other forge`, async ($, on) => {
    const { events, trace } = await watched($, on, polls, { ledger: null })

    expect(events).toMatchObject(EVENTS.map((event, index) => ({ ...event, number: 12, seq: index + 1 })))
    expect(trace.prompts).toHaveLength(EVENTS.length)
  })
}
