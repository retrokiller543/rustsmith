import type { EngineInterface } from 'claude-code'

import { runJson } from '../cli'
import type { GitHubPullRequest } from '../github'
import { CHECKS_PROJECTION, ciFromChecks, reviewState } from '../github'
import type { Origin } from '../origin'
import type { Activity, Head, PullReader } from './model'
import { toActivity } from './model'

const VIEW_FIELDS = 'state,isDraft,headRefOid,statusCheckRollup,updatedAt'
const VIEW_PROJECTION = `{state, isDraft, updatedAt, commit: .headRefOid, ${CHECKS_PROJECTION}}`
const SILENT_REVIEW = 'COMMENTED'

/** The head of a pull request as the `gh pr view` projection prints it. */
type GitHubHead = Pick<GitHubPullRequest, 'state' | 'isDraft' | 'commit' | 'checks'> & { updatedAt?: string }

/** A comment, inline comment or review as the GitHub REST API returns it. */
type GitHubPost = {
  id: number
  body?: string | null
  html_url?: string
  state?: string
  user?: { login?: string } | null
}

async function readPosts($: EngineInterface, origin: Origin, endpoint: string): Promise<GitHubPost[]> {
  const argv = ['gh', 'api', '--hostname', origin.host, '--paginate', '--slurp', endpoint]
  const pages = await runJson<GitHubPost[][]>($, argv)

  return pages.flat()
}

function reviewActivity(review: GitHubPost): Activity | null {
  const body = review.body?.trim() ?? ''

  if (body === '' && review.state === SILENT_REVIEW) return null

  return toActivity('review', review.id, review.user?.login, review.html_url, body || review.state?.toLowerCase())
}

async function readHead($: EngineInterface, origin: Origin, number: number): Promise<Head> {
  const argv = ['gh', 'pr', 'view', String(number), '--repo', `${origin.host}/${origin.owner}/${origin.repo}`]
  const head = await runJson<GitHubHead>($, [...argv, '--json', VIEW_FIELDS, '--jq', VIEW_PROJECTION])

  return { state: reviewState(head), commit: head.commit, ci: ciFromChecks(head.checks), updatedAt: head.updatedAt ?? '' }
}

async function readActivity($: EngineInterface, origin: Origin, number: number): Promise<Activity[]> {
  const repo = `${origin.owner}/${origin.repo}`
  const [comments, inline, reviews] = await Promise.all([
    readPosts($, origin, `repos/${repo}/issues/${number}/comments`),
    readPosts($, origin, `repos/${repo}/pulls/${number}/comments`),
    readPosts($, origin, `repos/${repo}/pulls/${number}/reviews`),
  ])
  const activity = [
    ...comments.map(post => toActivity('comment', post.id, post.user?.login, post.html_url, post.body ?? '')),
    ...reviews.map(reviewActivity),
    ...inline.map(post => toActivity('inline', post.id, post.user?.login, post.html_url, post.body ?? '')),
  ]

  return activity.filter(item => item !== null)
}

export function gitHubReader($: EngineInterface, origin: Origin): PullReader {
  return { head: number => readHead($, origin, number), activity: number => readActivity($, origin, number) }
}
