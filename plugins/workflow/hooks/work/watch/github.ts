import type { EngineInterface } from 'claude-code'

import { CliError, runJson } from '../cli'
import type { GitHubPullRequest } from '../github'
import { CHECKS_PROJECTION, ciFromCheck, ciFromChecks, NAMED_CHECKS_PROJECTION, reviewState } from '../github'
import type { Origin } from '../origin'
import type { Permission, Permissions } from './access'
import { newPosts, readPermissions } from './access'
import type { Access, Activity, ActivityRead, Check, Head, IsNew, PullReader } from './model'
import { isAccount, isOwnPost, toActivity } from './model'

const VIEW_FIELDS = 'state,isDraft,headRefOid,baseRefName,mergeable,statusCheckRollup,updatedAt'
const VIEW_PROJECTION = [
  '{state, isDraft, updatedAt, mergeable, commit: .headRefOid, base: .baseRefName,',
  `${CHECKS_PROJECTION}, ${NAMED_CHECKS_PROJECTION}}`,
].join(' ')
const TIP_QUERY = [
  'query($owner: String!, $repo: String!, $number: Int!) { viewer { login }',
  'repository(owner: $owner, name: $repo) { pullRequest(number: $number) { baseRef { target { oid } } } } }',
].join(' ')
const THREADS_QUERY = [
  'query($owner: String!, $repo: String!, $number: Int!, $endCursor: String) {',
  'repository(owner: $owner, name: $repo) { pullRequest(number: $number) {',
  'reviewThreads(first: 100, after: $endCursor) {',
  'pageInfo { hasNextPage endCursor }',
  'nodes { id isResolved comments(first: 1) { nodes { databaseId } } } } } } }',
].join(' ')
const SILENT_REVIEW = 'COMMENTED'
const BOT = 'Bot'
/** The associations with a repository that may come with write access; a member or collaborator may also only be allowed to read. */
const INSIDERS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR'])
/** A login of GitHub, checked before it stands in the path of a request. */
const LOGIN = /^[A-Za-z0-9][\w-]*$/

/** The head of a pull request as the `gh pr view` projection prints it. */
type GitHubHead = Pick<GitHubPullRequest, 'state' | 'isDraft' | 'commit' | 'checks'> & {
  updatedAt?: string
  base?: string
  mergeable?: string
  named?: { name?: string | null; state?: string | null }[]
}

/** The newest commit of the base branch and the account in use, as the GraphQL API returns them; no `baseRef` when the branch is gone. */
type GitHubTip = {
  data?: {
    viewer?: { login?: string }
    repository?: { pullRequest?: { baseRef?: { target?: { oid?: string } | null } | null } | null } | null
  }
}

/** A comment, inline comment or review as the GitHub REST API returns it. */
type GitHubPost = {
  id: number
  body?: string | null
  html_url?: string
  state?: string
  in_reply_to_id?: number
  author_association?: string
  user?: { login?: string; type?: string } | null
}

/** One page of a pull request's review threads as the GraphQL API returns it. */
type GitHubThreadPage = {
  data?: {
    repository?: {
      pullRequest?: {
        reviewThreads?: { nodes?: { id: string; isResolved: boolean; comments?: { nodes?: { databaseId?: number }[] } }[] }
      } | null
    } | null
  }
}

/** A review thread by the id of its first comment. */
type Threads = Map<number, NonNullable<Activity['thread']>>

async function readPosts($: EngineInterface, origin: Origin, endpoint: string): Promise<GitHubPost[]> {
  const argv = ['gh', 'api', '--hostname', origin.host, '--paginate', '--slurp', endpoint]
  const pages = await runJson<GitHubPost[][]>($, argv)

  return pages.flat()
}

/** The command that asks the GraphQL API about one pull request. */
function graphql(origin: Origin, number: number, query: string, ...paging: string[]): string[] {
  const variables = ['-f', `owner=${origin.owner}`, '-f', `repo=${origin.repo}`, '-F', `number=${number}`]

  return ['gh', 'api', 'graphql', '--hostname', origin.host, ...paging, '-f', `query=${query}`, ...variables]
}

/**
 * The newest commit of the base branch now, empty when the branch is gone, and the account in use. `gh pr view`
 * cannot tell: its `baseRefOid` stays at what the branch was when the pull request was last pushed.
 */
async function readTip($: EngineInterface, origin: Origin, number: number): Promise<{ baseCommit: string; account: string | null }> {
  const { data } = await runJson<GitHubTip>($, graphql(origin, number, TIP_QUERY))
  const pull = data?.repository?.pullRequest

  if (pull === undefined || pull === null) throw new CliError('gh', `no pull request #${number} in the answer about its base`)

  return { baseCommit: pull.baseRef?.target?.oid ?? '', account: data?.viewer?.login ?? null }
}

async function readThreads($: EngineInterface, origin: Origin, number: number): Promise<Threads> {
  const pages = await runJson<GitHubThreadPage[]>($, graphql(origin, number, THREADS_QUERY, '--paginate', '--slurp'))
  const threads: Threads = new Map()

  for (const page of pages) {
    const found = page.data?.repository?.pullRequest?.reviewThreads?.nodes

    if (found === undefined) throw new CliError('gh', `no review threads in the answer for pull request #${number}`)

    for (const node of found) {
      const first = node.comments?.nodes?.[0]?.databaseId

      if (first !== undefined) threads.set(first, { id: node.id, isResolved: node.isResolved })
    }
  }

  return threads
}

function toChecks(named: GitHubHead['named']): Check[] {
  return (named ?? []).flatMap(check =>
    typeof check.name === 'string' && typeof check.state === 'string' ? [{ name: check.name, state: ciFromCheck(check.state) }] : [],
  )
}

function toConflict(mergeable: string | undefined): boolean | null {
  if (mergeable === 'CONFLICTING') return true

  return mergeable === 'MERGEABLE' ? false : null
}

/** Who wrote the posts, and what GitHub was asked about them. */
type Authors = { account: string | null; permissions: Permissions }

/**
 * Whether the author may write: the account in use may, the permission GitHub answered decides about an insider,
 * and anyone else is a stranger, such as a member who hides their membership.
 */
function accessOf({ author_association, user }: GitHubPost, { account, permissions }: Authors): Access {
  if (isAccount(user?.login, account)) return 'writer'

  if (author_association === undefined || INSIDERS.has(author_association)) return permissions.get(user?.login ?? '') ?? 'unknown'

  return 'stranger'
}

function isBot(post: GitHubPost): boolean {
  return post.user?.type === BOT
}

function written(post: GitHubPost, authors: Authors): Pick<Activity, 'isBot' | 'access'> {
  return { isBot: isBot(post), access: accessOf(post, authors) }
}

/** A review that says nothing of its own, only gathering inline comments, is not activity. */
function isSilent(review: GitHubPost): boolean {
  return (review.body?.trim() ?? '') === '' && review.state === SILENT_REVIEW
}

function reviewActivity(review: GitHubPost, authors: Authors): Activity {
  const text = review.body?.trim() || review.state?.toLowerCase()

  return toActivity('review', review.id, review.user?.login, review.html_url, text, { ...written(review, authors), thread: null })
}

function postActivity(kind: 'comment' | 'inline', post: GitHubPost, threads: Threads, authors: Authors): Activity {
  const thread = kind === 'inline' ? (threads.get(post.in_reply_to_id ?? post.id) ?? null) : null

  return toActivity(kind, post.id, post.user?.login, post.html_url, post.body ?? '', { ...written(post, authors), thread })
}

/** One request, since every check makes it: the newest commit of the base takes another one and comes with the activity. */
async function readHead($: EngineInterface, origin: Origin, number: number): Promise<Head> {
  const argv = ['gh', 'pr', 'view', String(number), '--repo', `${origin.host}/${origin.owner}/${origin.repo}`]
  const view = await runJson<GitHubHead>($, [...argv, '--json', VIEW_FIELDS, '--jq', VIEW_PROJECTION])

  return {
    state: reviewState(view),
    commit: view.commit,
    ci: ciFromChecks(view.checks),
    checks: toChecks(view.named),
    isConflicted: toConflict(view.mergeable),
    base: view.base ?? '',
    baseCommit: '',
    updatedAt: view.updatedAt ?? '',
  }
}

/** Reads the posts, and beside them the newest commit of the base and the account in use. Only insiders among the authors of posts not seen before are asked about, so a read without news costs nothing more. */
async function readActivity($: EngineInterface, origin: Origin, number: number, isNew: IsNew): Promise<ActivityRead> {
  const repo = `${origin.owner}/${origin.repo}`
  const [{ baseCommit, account }, comments, inline, reviews] = await Promise.all([
    readTip($, origin, number),
    readPosts($, origin, `repos/${repo}/issues/${number}/comments`),
    readPosts($, origin, `repos/${repo}/pulls/${number}/comments`),
    readPosts($, origin, `repos/${repo}/pulls/${number}/reviews`),
  ])
  const threads: Threads = inline.length === 0 ? new Map() : await readThreads($, origin, number)
  const isForeign = (post: GitHubPost) => !isOwnPost(post.user?.login, post.body, account)
  const posts = {
    comment: comments.filter(isForeign),
    review: reviews.filter(review => isForeign(review) && !isSilent(review)),
    inline: inline.filter(isForeign),
  }
  const asked = newPosts<GitHubPost>(posts, isNew).filter(
    post => !isBot(post) && INSIDERS.has(post.author_association ?? '') && LOGIN.test(post.user?.login ?? ''),
  )
  const permissions = await readPermissions(asked.map(post => post.user?.login), account, person =>
    runJson<Permission>($, ['gh', 'api', '--hostname', origin.host, `repos/${repo}/collaborators/${person}/permission`]),
  )
  const authors = { account, permissions }
  const activity = [
    ...posts.comment.map(post => postActivity('comment', post, threads, authors)),
    ...posts.review.map(review => reviewActivity(review, authors)),
    ...posts.inline.map(post => postActivity('inline', post, threads, authors)),
  ]

  return { activity, baseCommit }
}

export function gitHubReader($: EngineInterface, origin: Origin): PullReader {
  return { head: number => readHead($, origin, number), activity: (number, isNew) => readActivity($, origin, number, isNew) }
}
