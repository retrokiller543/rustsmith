import { reviewsKey } from '../items/review'
import { slug } from '../view/inbox'
import { ROOT, type TestEngine, type TestOn, type Trace } from './fixtures'
import { askedTab, FULL, type InboxSize, type InboxUi, openInbox, openReader, requestHost } from './inbox-kit'
import { begin, DRAFT, readyKey, show } from './items-kit'

/** A session in which a plan of this text waits for its approval, and the Reader open on it; the host's trace, the Reader and the element id of the plan's item. */
export async function planReader($: TestEngine, on: TestOn, text: string, size: InboxSize = {}) {
  const trace = await begin($, on, { files: { [DRAFT]: text } })

  await show($)

  return { trace, ui: await openReader($, size), id: slug(await readyKey(text)) }
}

/** The full Reader open on one question, `Which zone?`, whose stored text is `context`. */
export async function zoneReader($: TestEngine, on: TestOn, context: string) {
  return askedTab($, on, [['Which zone?', { context }]], FULL)
}

/** The full Reader of a session that asked nothing and holds one notice, a fixed typo of the pull request #12. */
export async function noticeReader($: TestEngine, on: TestOn) {
  return askedTab($, on, [], { ...FULL, host: requestHost([{ number: 12, kind: 'fix', summary: 'typo fixed', at: 'then' }]) })
}

/** Changes the stored text of the plan that waits, and its draft with it, and leaves the digest an approval of it is kept under. */
export function tamper({ files, store }: Pick<Trace, 'files' | 'store'>, text: string) {
  const { reviews } = store.get(reviewsKey(ROOT)) as { reviews: object[] }

  files.set(DRAFT, text)
  store.set(reviewsKey(ROOT), { version: 1, reviews: reviews.map(review => ({ ...review, text })) })
}

/** Changes the stored text of the plan that waits while its pane `ui` is open, as `tamper` does, and looks again: the pane of `size`, drawn from the changed text. */
export async function afterTamper($: TestEngine, { trace, ui }: { trace: Trace; ui: InboxUi }, text: string, size: InboxSize = {}) {
  tamper(trace, text)
  await ui.unmount()

  return openInbox($, size)
}

/** The text of each row of the list of the Reader, in order. */
export async function rows(ui: InboxUi): Promise<string[]> {
  return (await ui.findAll({ type: 'Button' })).filter(({ key }) => key?.startsWith('open-')).map(({ text }) => text)
}

/** The rows of that list that are marked as open. */
export async function openRows(ui: InboxUi): Promise<string[]> {
  return (await rows(ui)).filter(row => row.startsWith('▸'))
}

/** The stored text the Source view shows, with the line break back that each box but the last of a part leaves to the next. */
export async function sourceShown(ui: InboxUi): Promise<string> {
  return (await ui.findAll({ type: 'Box' })).filter(({ key }) => key?.startsWith('at-')).map(({ text }) => text).join('\n')
}
