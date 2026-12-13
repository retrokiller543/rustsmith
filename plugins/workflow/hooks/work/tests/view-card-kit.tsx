import type { Option } from '../../../types'
import type { Elements } from '../view/shared'
import { PANE, fakeHost, type TestEngine, type TestOn } from './fixtures'

const DRAWING = 'card-kit'

/** The options of the choices the tests draw: the first is recommended and carries a detail. */
export const OPTIONS: readonly Option[] = [
  { label: 'Fix', detail: 'Same rule fixed in #55.', isRecommended: true },
  { label: 'Defer', detail: '', isRecommended: false },
  { label: 'Not a bug', detail: '', isRecommended: false },
]

/** A pane of the test's own that draws what the latest `draw` was given; the plugin draws nothing there. */
export function cardPane($: TestEngine, on: TestOn) {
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

/** The `onPress` of the element keyed `key` in a tree that has not been drawn yet, so that a test can press it. */
export function onPressOf(tree: unknown, key: string): (() => void) | undefined {
  const { props, children, onPress } = tree as { props?: { key?: string }; children?: unknown[]; onPress?: () => void }

  return props?.key === key ? onPress : (children ?? []).map(child => onPressOf(child, key)).find(found => found !== undefined)
}
