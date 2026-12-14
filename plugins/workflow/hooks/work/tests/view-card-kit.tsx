import type { Option } from '../../../types'

/** The options of the choices the tests draw: the first is recommended and carries a detail. */
export const OPTIONS: readonly Option[] = [
  { label: 'Fix', detail: 'Same rule fixed in #55.', isRecommended: true },
  { label: 'Defer', detail: '', isRecommended: false },
  { label: 'Not a bug', detail: '', isRecommended: false },
]

/** The `onPress` of the element keyed `key` in a tree that has not been drawn yet, so that a test can press it. */
export function onPressOf(tree: unknown, key: string): (() => void) | undefined {
  const { props, children, onPress } = tree as { props?: { key?: string }; children?: unknown[]; onPress?: () => void }

  return props?.key === key ? onPress : (children ?? []).map(child => onPressOf(child, key)).find(found => found !== undefined)
}
