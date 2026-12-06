import type { EngineInterface } from 'claude-code'

import { runJson } from '../cli'
import type { ForgejoLogin, ForgejoPullRequest } from '../forgejo'
import { api, readCi, reviewState } from '../forgejo'
import type { Origin } from '../origin'
import type { Activity, Head, PullReader } from './model'
import { toActivity } from './model'

const PAGE_SIZE = 50
const MAX_PAGES = 20
const SILENT_REVIEW = 'COMMENT'

/** A comment or inline review comment as the Forgejo API returns it. */
type ForgejoPost = {
  id: number
  body?: string
  html_url?: string
  user?: { login?: string }
}

/** A pull request review as the Forgejo API returns it. */
type ForgejoReview = ForgejoPost & { state?: string; comments_count?: number }

/** Where one watched pull request lives and how to reach it. */
type Target = { login: ForgejoLogin; base: string }

/**
 * Forgejo pages every list; a page shorter than the requested size is the last one,
 * and `MAX_PAGES` bounds a thread that grows faster than it is read.
 */
async function readAll<T>($: EngineInterface, { login, base }: Target, path: string): Promise<T[]> {
  const items: T[] = []

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const batch = await runJson<T[]>($, api(login, `${base}/${path}?limit=${PAGE_SIZE}&page=${page}`))

    items.push(...batch)

    if (batch.length < PAGE_SIZE) break
  }

  return items
}

function reviewActivity(review: ForgejoReview): Activity | null {
  const body = review.body?.trim() ?? ''

  if (body === '' && review.state === SILENT_REVIEW) return null

  return toActivity('review', review.id, review.user?.login, review.html_url, body || review.state?.toLowerCase())
}

async function readInline(
  $: EngineInterface,
  target: Target,
  number: number,
  reviews: readonly ForgejoReview[],
): Promise<ForgejoPost[]> {
  const commented = reviews.filter(review => (review.comments_count ?? 0) > 0)
  const pages = await Promise.all(
    commented.map(review => runJson<ForgejoPost[]>($, api(target.login, `${target.base}/pulls/${number}/reviews/${review.id}/comments`))),
  )

  return pages.flat()
}

async function readHead($: EngineInterface, origin: Origin, login: ForgejoLogin, number: number): Promise<Head> {
  const head = await runJson<ForgejoPullRequest>($, api(login, `repos/${origin.owner}/${origin.repo}/pulls/${number}`))
  const commit = head.head?.sha ?? ''
  const ci = commit === '' ? null : await readCi($, origin, login, commit)

  return { state: reviewState(head), commit, ci, updatedAt: head.updated_at ?? '' }
}

async function readActivity($: EngineInterface, origin: Origin, login: ForgejoLogin, number: number): Promise<Activity[]> {
  const target = { login, base: `repos/${origin.owner}/${origin.repo}` }
  const [comments, reviews] = await Promise.all([
    readAll<ForgejoPost>($, target, `issues/${number}/comments`),
    readAll<ForgejoReview>($, target, `pulls/${number}/reviews`),
  ])
  const inline = await readInline($, target, number, reviews)
  const activity = [
    ...comments.map(post => toActivity('comment', post.id, post.user?.login, post.html_url, post.body)),
    ...reviews.map(reviewActivity),
    ...inline.map(post => toActivity('inline', post.id, post.user?.login, post.html_url, post.body)),
  ]

  return activity.filter(item => item !== null)
}

export function forgejoReader($: EngineInterface, origin: Origin, login: ForgejoLogin): PullReader {
  return { head: number => readHead($, origin, login, number), activity: number => readActivity($, origin, login, number) }
}
