import type { EngineInterface } from 'claude-code'

import { orTell } from '../errors'
import { plain } from '../one-line'
import { codeSpan, safeLine } from '../ship/model'
import { askConsent, consentOn, dropConsents } from './consent'
import { endWork } from './finish'
import type { ConsentAbout, WorkItem } from './model'
import { branchesIn, itemId, itemName } from './model'
import { itemsIn, moveItem } from './registry'
import { notGoneReason } from './sessions'
import type { Named, Place } from './tool'
import { WorkRefusal } from './tool'

/** How a call names an item, with the goal of small work, whose branch may say little. */
function nameOf(item: WorkItem): string {
  return plain(safeLine(item.kind === 'plan' ? `slug ${item.slug}` : `branch ${item.branch.name} (${item.goal})`))
}

/** The item a call names, whichever session holds it, or the only one of this session when it names none; refuses to pick one of several. */
export async function itemNamed($: EngineInterface, { repo, session }: Place, { slug, branch }: Named): Promise<WorkItem> {
  const items = await itemsIn($, repo)
  const mine = items.filter(item => item.session === session)
  const named = items.find(item => (item.kind === 'plan' ? item.slug === slug : item.branch.name === branch))
  const isUnnamed = slug === null && branch === null
  const found = isUnnamed ? mine[0] : named

  if (isUnnamed && mine.length > 1) throw new WorkRefusal(`This session holds more than one piece of work, so pass the one you mean: ${mine.map(nameOf).join(', or ')}.`)

  if (found !== undefined) return found

  if (slug !== null) throw new WorkRefusal(`No plan ${slug} is registered.`)

  throw new WorkRefusal(branch === null ? 'Name the work: slug for a plan, branch for small work.' : `No small work is registered on ${branch}; name a plan with slug.`)
}

/** The item a call names, refused when another session holds it. */
export async function ownItem($: EngineInterface, place: Place, named: Named): Promise<WorkItem> {
  const item = await itemNamed($, place, named)

  if (item.session !== place.session) throw new WorkRefusal(`${itemName(item)} belongs to another session; once that one is gone, action take-over makes it this session's.`)

  return item
}

/** What is on disk and on the forge for an item, as a Markdown list with one item for each branch, as a person is told what stays. */
function leftOf(item: WorkItem): string[] {
  const branches = branchesIn(item).map(({ name, worktree, pull }) => `- ${codeSpan(name)}${worktree === null ? ', without a worktree' : ` in ${codeSpan(worktree)}`}${pull === null ? '' : `, #${pull}`}`)

  return [...branches, ...(item.kind === 'plan' ? [`- the draft ${codeSpan(item.draft)}`] : [])]
}

/** Puts a question in Needs you, or reads the answer the person gave it there: null once they approved it, else what the agent is told after asking. Refuses while it waits, and once after any other answer, which is then forgotten so that it can be asked again. */
async function askedFirst($: EngineInterface, about: ConsentAbout): Promise<string | null> {
  const held = await consentOn($, about)

  if (held === null) {
    await askConsent($, { ...about, askedAt: new Date(await $.clock.now()).toISOString() })

    return `Only the person can allow this: the question is in Needs you, and they are notified. Once they approved it there, call work with action ${about.kind} again.`
  }

  if (held.answer === null) throw new WorkRefusal("This waits on the person's answer in the Needs you tab.")

  if (held.answer.isApproved) return null

  await dropConsents($, about.repo, about)

  throw new WorkRefusal(`The person did not approve this; they answered "${held.answer.text}".`)
}

/** What a question about an item is tied to: the item as it is, and the words the person is asked in, as Markdown: `intro`, then the list of what is on disk and on the forge. */
function aboutOf(kind: ConsentAbout['kind'], { repo, session }: Place, item: WorkItem, title: string, intro: string): ConsentAbout {
  const approvedAt = item.kind === 'plan' ? (item.approved?.at ?? null) : null

  return { repo, kind, id: itemId(item), approvedAt, owner: item.session, asker: session, title: plain(safeLine(title)), detail: [intro, '', ...leftOf(item)].join('\n') }
}

/** Gives up an item of this session once the person approved that: its entry ends, with the approved text, and nothing on disk or on the forge is touched. Answers what is left. */
export async function giveUp($: EngineInterface, place: Place, item: WorkItem): Promise<string> {
  const name = itemName(item)
  const left = leftOf(item)
  const reply = await askedFirst($, aboutOf('give-up', place, item, `Give up "${name}"?`, 'Its entry ends, and a plan is not frozen any more. Nothing is deleted; this stays:'))

  if (reply !== null) return reply

  await endWork($, place, item)

  return [`${name} is given up and no longer registered. Nothing was deleted; this is left for the person to keep or remove, with any open pull request:`, ...left].join('\n')
}

/** Takes an item over from a session that is gone, once the person approved that. The answer left over is tied to the former owner and asker, so it approves nothing else, and a failure to clear it is told in a toast. Answers what to tell and answers what to tell with whether it was taken. Whether it is gone is checked before the question and again before the item moves; when nobody can tell, it counts as running. `makeRoom` refuses when this session has no room for the item, and runs once the other session is known to be gone. */
export async function takeOver($: EngineInterface, place: Place, item: WorkItem, makeRoom: () => Promise<void>): Promise<{ reply: string; isTaken: boolean }> {
  const name = itemName(item)

  if (item.session === place.session) throw new WorkRefusal(`${name} is this session's already.`)

  const running = await notGoneReason($, item.session)

  if (running !== null) throw new WorkRefusal(`${name} is not taken over: ${running}.`)

  await makeRoom()

  const intro = `The session that held it (${codeSpan(item.session)}) does not run any more. The work becomes this session's; nothing on disk changes:`
  const reply = await askedFirst($, aboutOf('take-over', place, item, `Take over "${name}" in this session?`, intro))

  if (reply !== null) return { reply, isTaken: false }

  if (!(await moveItem($, place.repo, itemId(item), item.session, place.session))) throw new WorkRefusal(`${name} was taken or ended by another session just now.`)

  await orTell($, 'The answered question could not be cleared', dropConsents($, place.repo, itemId(item)))

  return { reply: [`${name} is this session's now, as it was left:`, ...leftOf(item)].join('\n'), isTaken: true }
}
