import { expect, test } from 'claude-code/testing'

import { act, finishing } from './finish-kit'
import { BOTTOM } from './items-kit'
import { laterListed, OTHER_REPO } from './later-repo-kit'
import { keptScope } from './scope-kit'
import { openTab, texts } from './session-kit'

test('a watched pull request stands with the work of the repository its worktree is in, when two repositories hold a branch of its name', async ($, on) => {
  const later = laterListed(BOTTOM, 7)

  keptScope(on, { kind: 'item', repo: OTHER_REPO, id: `act:${BOTTOM}` })
  await finishing($, on, later.git, act(), { files: later.files, ...later.extra })

  const ui = await openTab($, 'work')

  expect(await texts(ui)).toContain('Watching #7')
  await ui.unmount()
})
