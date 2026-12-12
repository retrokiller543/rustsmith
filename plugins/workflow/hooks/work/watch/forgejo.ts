import type { EngineInterface } from 'claude-code'

import { runJson } from '../cli'
import type { ForgejoLogin, ForgejoPullRequest } from '../forgejo'
import { api, checksFromStatus, ciFromStatus, readStatus, reviewState } from '../forgejo'
import type { Origin } from '../origin'
import type { Permission, Permissions } from './access'
import { newPosts, readPermissions } from './access'
import type { Activity, ActivityRead, Head, IsNew, PullReader } from './model'
import { isOwnPost, toActivity } from './model'

const PAGE_SIZE = 50
const MAX_PAGES = 20
const SILENT_REVIEW = 'COMMENT'
const BOT_SUFFIX = '[bot]'
/** The id of Ghost, who stands in for the author of a post after their account was deleted: most often a person. */
const GHOST_ID = -1

/** A comment or inline review comment as the Forgejo API returns it. */
type ForgejoPost = {
  id: number
  body?: string
  html_url?: string
  user?: { login?: string; id?: number }
}

/** An inline review comment, with the fields that place it in a conversation. */
type ForgejoInline = ForgejoPost & {
  pull_request_review_id?: number
  path?: string
  position?: number
  original_position?: number
  resolver?: { login?: string } | null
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

/**
 * Whether an automated account wrote the post. Forgejo's API has no account type, so only what the server
 * says counts: a system account (a negative id, such as -2 of Forgejo Actions, but not Ghost) or a login ending
 * in `[bot]`. A bot with an ordinary account counts as a person.
 */
function isBot(user: ForgejoPost['user']): boolean {
  const id = user?.id ?? 0

  return (id < 0 && id !== GHOST_ID) || (user?.login?.endsWith(BOT_SUFFIX) ?? false)
}

function written({ user }: ForgejoPost, permissions: Permissions): Pick<Activity, 'isBot' | 'access'> {
  return { isBot: isBot(user), access: permissions.get(user?.login ?? '') ?? 'unknown' }
}

/**
 * The conversation an inline comment belongs to. Forgejo has no thread id, but a conversation is the comments
 * of one review on the same file and line, and a reply joins the review it answers; so the id is built from
 * the review, the path and both positions. A comment with no review or no path has no thread.
 */
function threadId(post: ForgejoInline): string | null {
  if (post.pull_request_review_id === undefined || !post.path) return null

  return [post.pull_request_review_id, post.path, post.position ?? '', post.original_position ?? ''].join(':')
}

/** The threads of the inline comments by id; one is resolved when any comment in it has a resolver. */
function resolvedThreads(inline: readonly ForgejoInline[]): Map<string, boolean> {
  const threads = new Map<string, boolean>()

  for (const post of inline) {
    const id = threadId(post)

    if (id === null) continue

    threads.set(id, (threads.get(id) ?? false) || (post.resolver ?? null) !== null)
  }

  return threads
}

function commentActivity(post: ForgejoPost, permissions: Permissions): Activity {
  return toActivity('comment', post.id, post.user?.login, post.html_url, post.body, { ...written(post, permissions), thread: null })
}

function inlineActivity(post: ForgejoInline, permissions: Permissions, threads: ReadonlyMap<string, boolean>): Activity {
  const id = threadId(post)
  const thread = id === null ? null : { id, isResolved: threads.get(id) ?? false }

  return toActivity('inline', post.id, post.user?.login, post.html_url, post.body, { ...written(post, permissions), thread })
}

/** A review that says nothing of its own, only gathering inline comments, is not activity. */
function isSilent(review: ForgejoReview): boolean {
  return (review.body?.trim() ?? '') === '' && review.state === SILENT_REVIEW
}

function reviewActivity(review: ForgejoReview, permissions: Permissions): Activity {
  const text = review.body?.trim() || review.state?.toLowerCase()

  return toActivity('review', review.id, review.user?.login, review.html_url, text, { ...written(review, permissions), thread: null })
}

async function readInline(
  $: EngineInterface,
  target: Target,
  number: number,
  reviews: readonly ForgejoReview[],
): Promise<ForgejoInline[]> {
  const commented = reviews.filter(review => (review.comments_count ?? 0) > 0)
  const pages = await Promise.all(
    commented.map(review => runJson<ForgejoInline[]>($, api(target.login, `${target.base}/pulls/${number}/reviews/${review.id}/comments`))),
  )

  return pages.flat()
}

/**
 * Whether the pull request cannot be merged as it is. `mergeable: true` is a clear no; `false` is null, because
 * Forgejo answers false for a conflict, a check still running, a failed check and a draft, and never says which.
 */
function conflictOf(head: ForgejoPullRequest): boolean | null {
  return head.mergeable === true ? false : null
}

async function readHead($: EngineInterface, origin: Origin, login: ForgejoLogin, number: number): Promise<Head> {
  const pull = await runJson<ForgejoPullRequest>($, api(login, `repos/${origin.owner}/${origin.repo}/pulls/${number}`))
  const commit = pull.head?.sha ?? ''
  const status = commit === '' ? null : await readStatus($, origin, login, commit)

  return {
    state: reviewState(pull),
    commit,
    ci: status === null ? null : ciFromStatus(status),
    checks: status === null ? [] : checksFromStatus(status),
    isConflicted: conflictOf(pull),
    base: pull.base?.ref ?? '',
    baseCommit: pull.base?.sha ?? '',
    updatedAt: pull.updated_at ?? '',
  }
}

/** Reads the posts; only the authors of the ones not seen before are asked about, so a read without news costs nothing more. */
async function readActivity(
  $: EngineInterface,
  origin: Origin,
  login: ForgejoLogin,
  number: number,
  isNew: IsNew,
): Promise<ActivityRead> {
  const account = login.user === '' ? null : login.user
  const target = { login, base: `repos/${origin.owner}/${origin.repo}` }
  const [comments, reviews] = await Promise.all([
    readAll<ForgejoPost>($, target, `issues/${number}/comments`),
    readAll<ForgejoReview>($, target, `pulls/${number}/reviews`),
  ])
  const inline = await readInline($, target, number, reviews)
  const threads = resolvedThreads(inline)
  const isForeign = (post: ForgejoPost) => !isOwnPost(post.user?.login, post.body, account)
  const posts = {
    comment: comments.filter(isForeign),
    review: reviews.filter(review => isForeign(review) && !isSilent(review)),
    inline: inline.filter(isForeign),
  }
  const people = newPosts<ForgejoPost>(posts, isNew).filter(post => !isBot(post.user))
  const permissions = await readPermissions(people.map(post => post.user?.login), account, person =>
    runJson<Permission>($, api(login, `${target.base}/collaborators/${encodeURIComponent(person)}/permission`)),
  )
  const activity = [
    ...posts.comment.map(post => commentActivity(post, permissions)),
    ...posts.review.map(review => reviewActivity(review, permissions)),
    ...posts.inline.map(post => inlineActivity(post, permissions, threads)),
  ]

  return { activity }
}

export function forgejoReader($: EngineInterface, origin: Origin, login: ForgejoLogin): PullReader {
  return {
    head: number => readHead($, origin, login, number),
    activity: (number, isNew) => readActivity($, origin, login, number, isNew),
  }
}
