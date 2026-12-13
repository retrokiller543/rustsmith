import type { EngineInterface, RenderElement, RenderSurface } from 'claude-code'

import type { Elements } from './shared'
import { revealed } from './plan-text'

declare module 'claude-code' {
  /** The optional prismantis noun, which a build may lack: `markdown` answers a drawn tree, or undefined when it cannot draw the text. */
  interface EngineInterface {
    prismantis: { markdown: (args: { surface: RenderSurface; text: string; columns: number }) => Promise<RenderElement | undefined> }
  }
}

/** The part of the engine that draws Markdown: prismantis, which a build may lack. */
type Drawer = Pick<EngineInterface, 'prismantis'>

/** The surface and element table a drawing is made for. */
type Drawing = { surface: RenderSurface; elements: Elements }

/** A text to draw: the id its drawing is kept under, the text and the columns it is drawn in. */
type Text = { id: string; text: string; columns: number }

/** The text drawn by prismantis, or undefined when prismantis is absent, throws or draws nothing. */
async function drawnBy($: Drawer, surface: RenderSurface, text: string, columns: number): Promise<RenderElement | undefined> {
  return (async () => $.prismantis.markdown({ surface, text, columns }))().catch(() => undefined)
}

/** Each text drawn as Markdown and kept by its id: by prismantis when it answers a tree, else by the engine's own `Markdown`. Every text is revealed first, so nothing it holds draws as nothing. */
export async function prepareTexts($: Drawer, { surface, elements }: Drawing, texts: readonly Text[]): Promise<ReadonlyMap<string, RenderElement>> {
  const drawn = await Promise.all(
    texts.map(async ({ id, text, columns }) => {
      const shown = revealed(text)
      const tree = await drawnBy($, surface, shown, columns)

      return [id, tree ?? elements.Markdown({ key: `markdown-${id}`, text: shown })] as const
    }),
  )

  return new Map(drawn)
}
