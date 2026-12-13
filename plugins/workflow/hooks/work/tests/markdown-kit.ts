import type { EngineInterface, RenderElement, RenderSurface } from 'claude-code'

import type { Elements } from '../view/shared'

/** What prismantis is asked: the surface, the text and the columns. */
export type Asked = { surface: RenderSurface; text: string; columns: number }

/** A fake prismantis: what it answers for a question. */
type Answer = (args: Asked) => Promise<RenderElement | undefined>

/** The drawing, the tree prismantis can answer, the questions it was asked, and how to read a drawn Markdown element and to give an engine a prismantis. */
export function markdownKit($: object) {
  const surface: RenderSurface = 'terminal'
  const elements = { Markdown: ({ text }: { text: string }) => ({ type: 'Markdown', props: { text } }) } as unknown as Elements
  const tree = { type: 'Text', props: {}, children: ['drawn by prismantis'] } as unknown as RenderElement
  const asked: Asked[] = []

  return {
    engine: $ as Pick<EngineInterface, 'prismantis'>,
    drawing: { surface, elements },
    tree,
    asked,
    textOf: (element: RenderElement | undefined) => (element as unknown as { props: { text: string } }).props.text,
    withPrismantis: (answer: Answer) => ({ prismantis: { markdown: answer } }),
  }
}
