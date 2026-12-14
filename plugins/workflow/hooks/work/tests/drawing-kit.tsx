import type { Elements } from '../view/shared'
import { PANE, fakeHost, type TestEngine, type TestOn } from './fixtures'

const DRAWING = 'drawing-kit'

/** A pane of the test's own that draws what the latest `draw` was given, so that the engine checks the tree; the plugin draws nothing there. */
export function drawingPane($: TestEngine, on: TestOn) {
  let build: (elements: Elements) => unknown = () => null

  fakeHost(on, { commands: {} })
  on('ui.render', { component: 'Pane', requestId: DRAWING }, ($, e) => build($.ui.resolve(e)) as never)

  return {
    draw: (columns: number, what: (elements: Elements) => unknown) => {
      build = what

      return $.ui.mount({ ...PANE, requestId: DRAWING, props: { ...PANE.props, bodyColumns: columns } })
    },
  }
}
