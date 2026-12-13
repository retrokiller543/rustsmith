import { reviewsKey } from '../items/review'
import { slug } from '../view/inbox'
import { ROOT, type TestEngine, type TestOn, type Trace } from './fixtures'
import { type InboxSize, type InboxUi, mountReader } from './inbox-kit'
import { begin, DRAFT, readyKey, show } from './items-kit'

/** A session in which a plan of this text waits for its approval, and the Reader open on it; the host's trace, the Reader and the element id of the plan's item. */
export async function planReader($: TestEngine, on: TestOn, text: string, size: InboxSize = {}) {
  const trace = await begin($, on, { files: { [DRAFT]: text } })

  await show($)

  return { trace, ui: await mountReader($, size), id: slug(await readyKey(text)) }
}

/** Changes the stored text of the plan that waits, and its draft with it, and leaves the digest an approval of it is kept under. */
export function tamper({ files, store }: Pick<Trace, 'files' | 'store'>, text: string) {
  const { reviews } = store.get(reviewsKey(ROOT)) as { reviews: object[] }

  files.set(DRAFT, text)
  store.set(reviewsKey(ROOT), { version: 1, reviews: reviews.map(review => ({ ...review, text })) })
}

/** The stored text the Source view shows, with the line break back that each box but the last of a part leaves to the next. */
export async function sourceShown(ui: InboxUi): Promise<string> {
  return (await ui.findAll({ type: 'Box' })).filter(({ key }) => key?.startsWith('at-')).map(({ text }) => text).join('\n')
}
