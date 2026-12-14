import type { EngineInterface, RenderElement, RenderSurface } from 'claude-code'

import type { Elements } from './shared'

declare module 'claude-code' {
  /** The optional prismantis noun, which a build may lack: `markdown` answers a drawn tree, or undefined when it cannot draw the text. */
  interface EngineInterface {
    prismantis: { markdown: (args: { surface: RenderSurface; text: string; columns: number }) => Promise<RenderElement | undefined> }
  }
}

/** The part of the engine that draws Markdown: prismantis, which a build may lack. */
type Drawer = Pick<EngineInterface, 'prismantis'>

/** The surface and element table a drawing is made for. */
export type Drawing = { surface: RenderSurface; elements: Elements }

/** A text to draw: the id its drawing is kept under, the text and the columns it is drawn in. */
export type DrawnText = { id: string; text: string; columns: number }

const REFUSED = /(?![\t\n\r])[\p{Cc}\u{10EEEE}]/gu

/** The text as the engine's `Markdown` takes it: without the control characters other than tab and line breaks, and without U+10EEEE, which marks an image cell. The engine refuses a whole pane over one of them, and prismantis drops control characters itself. */
function acceptedByEngine(text: string): string {
  return text.replace(REFUSED, '')
}

/** The text drawn by prismantis, or undefined when prismantis is absent, throws or draws nothing. */
async function drawnBy($: Drawer, surface: RenderSurface, text: string, columns: number): Promise<RenderElement | undefined> {
  return (async () => $.prismantis.markdown({ surface, text, columns }))().catch(() => undefined)
}

/** Each text drawn as Markdown and kept by its id: by prismantis when it answers a tree, else by the engine's own `Markdown`. Prismantis gets the text as it is stored; the engine too, but for the characters it refuses. */
export async function prepareTexts($: Drawer, { surface, elements }: Drawing, texts: readonly DrawnText[]): Promise<ReadonlyMap<string, RenderElement>> {
  const drawn = await Promise.all(
    texts.map(async ({ id, text, columns }) => {
      const tree = await drawnBy($, surface, text, columns)

      return [id, tree ?? elements.Markdown({ key: `markdown-${id}`, text: acceptedByEngine(text) })] as const
    }),
  )

  return new Map(drawn)
}
