import { exactBlocks, exactText, type BlockKind } from '../view/exact-text'
import { drawingPane } from './drawing-kit'
import { PANE, type TestEngine, type TestOn } from './fixtures'

/** One element of a drawn exact text that shows text: its type, that text, and the language of a `Code`. */
export type Drawn = { type: string; text: string; language?: string }

/** The kinds of the blocks an exact text is cut into, in order. */
export function kindsOf(text: string): BlockKind[] {
  return exactBlocks(text).map(block => block.kind)
}

/** The blocks of an exact text joined, which must be the text. */
export function joinedBlocks(text: string): string {
  return exactBlocks(text).map(block => block.text).join('')
}

/** Mounts an exact text in a pane of the test's own, so the engine checks the tree, and answers what is drawn, in order. */
export async function drawnExact($: TestEngine, on: TestOn, text: string): Promise<Drawn[]> {
  const ui = await drawingPane($, on).draw(PANE.props.bodyColumns, elements => exactText(elements, text))
  const drawn = (await ui.findAll({})).filter(element => ['Text', 'Markdown', 'Code'].includes(element.type))

  await ui.unmount()

  return drawn.map(element => ({ type: element.type, text: element.text, ...(element.props.language === undefined ? {} : { language: String(element.props.language) }) }))
}
