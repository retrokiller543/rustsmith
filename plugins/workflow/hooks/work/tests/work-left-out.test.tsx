import { expect, test } from 'claude-code/testing'

import type { WorkPlan } from '../view/work-plan'
import { drawWork } from '../view/work'
import { drawingPane } from './drawing-kit'
import type { TestEngine, TestOn } from './fixtures'
import { texts } from './session-kit'

const EMPTY: WorkPlan = {
  attached: null,
  other: { total: 0, items: [], itemsLeftOut: 0, needYou: 0, unowned: 0 },
  pullsElsewhere: [],
  pullsElsewhereLeftOut: 0,
  checkouts: [],
  checkoutsLeftOut: 0,
  searched: null,
  runs: [],
  runsLeftOut: 0,
  watch: null,
  forge: [],
  forgeLeftOut: 0,
}

/** What the Work tab draws from `plan`, with nothing folded and nothing waiting. */
async function drawnFrom($: TestEngine, on: TestOn, plan: WorkPlan): Promise<string[]> {
  const pane = drawingPane($, on)
  const ui = await pane.draw(60, elements => drawWork(elements, { plan, unfolded: new Set(), waiting: null, columns: 60 }, {} as never))
  const drawn = await texts(ui)

  await ui.unmount()

  return drawn
}

test('repositories whose forge is left out are counted as more, without a plural of its own', async ($, on) => {
  const forge = Array.from({ length: 8 }, (_, at) => ({ key: `forge-${at}`, text: `repo${at} · GitHub · read now`, tone: null }))
  const drawn = await drawnFrom($, on, { ...EMPTY, forge, forgeLeftOut: 2 })

  expect(drawn).toContain('2 more not shown')
})

test('problems of the watch past the limit are counted in the error colour', async ($, on) => {
  const pane = drawingPane($, on)
  const watch = { pulls: [], pullsLeftOut: 0, problems: ['a', 'b', 'c', 'd', 'e', 'f'], problemsLeftOut: 3, pending: 0 }
  const ui = await pane.draw(60, elements => drawWork(elements, { plan: { ...EMPTY, watch }, unfolded: new Set(), waiting: null, columns: 60 }, {} as never))

  expect((await ui.find({ type: 'Text', text: '3 more problems not shown' }))?.props.color).toBe('error')
  await ui.unmount()
})
