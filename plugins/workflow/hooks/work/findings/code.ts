import type { EngineInterface, RenderElement } from 'claude-code'

import type { InboxItem } from '../inbox/collect'
import { codeId, findingCode } from '../view/finding-code'
import type { Elements } from '../view/shared'
import { excerptOf } from './excerpt'

/** What a finding needs to show its code: the review's fix or that it was too long, its place, and whether the review is stale. */
export type Located = Pick<InboxItem, 'fix' | 'isFixLong' | 'place' | 'isStale'>

/** The drawn texts of an open finding with its code added under `codeId(id)` when it has one: its fix, or else the lines around its place, read now from the worktree. */
export async function withCode($: EngineInterface, elements: Elements, id: string, finding: Located, texts: ReadonlyMap<string, RenderElement>): Promise<ReadonlyMap<string, RenderElement>> {
  const { place } = finding
  const excerpt = finding.fix === '' && place !== null && place.line !== null ? await excerptOf($, place.worktree, place.file, place.line) : null
  const code = findingCode(elements, finding, excerpt)

  return code === null ? texts : new Map([...texts, [codeId(id), code]])
}
