import { expect, test } from 'claude-code/testing'

import { parseOrigin } from '../origin'
import { BRANCH, fakeHost, NO_FORGE, TREE } from './fixtures'
import { openSidebar, spawnImplementer, startSession } from './session-kit'

const PLAN = [
  '# Timezone offsets',
  '',
  `**Branch:** ${BRANCH}`,
  '',
  '## Tasks',
  '',
  '- [x] **T1 — parse offsets**',
  '- [ ] **T2 — format offsets**',
  '- [ ] **Review** — workflow:review passes',
].join('\n')

test('origin URLs in scp, ssh and https form resolve to host, owner and repo', () => {
  expect(parseOrigin('git@github.com:acme/shop.git')).toEqual({ host: 'github.com', owner: 'acme', repo: 'shop' })
  expect(parseOrigin('ssh://git@git.example.org:2222/infra/kube.git')).toEqual({
    host: 'git.example.org',
    owner: 'infra',
    repo: 'kube',
  })
  expect(parseOrigin('https://Forge.Example.org/team/app')).toEqual({
    host: 'forge.example.org',
    owner: 'team',
    repo: 'app',
  })
  expect(parseOrigin('/srv/git/app.git')).toBeNull()
})

test('a worktree shows its local changes, plan progress and the implementer working in it', async ($, on) => {
  fakeHost(on, {
    commands: {
      'git remote get-url origin': { stdout: 'git@code.example.org:team/app.git\n' },
      ...NO_FORGE,
    },
    plans: { '2026-12-05-tz': PLAN },
    changes: 2,
    unpushed: 1,
  })

  await startSession($)
  await spawnImplementer($, 'Build T2 of the plan', 'format offsets')

  const ui = await openSidebar($)

  expect((await ui.find({ type: 'Text', text: /^feat\// }))?.text).toBe(BRANCH)
  expect((await ui.find({ type: 'Text', text: /plan/ }))?.text).toBe('plan 1/3')
  expect((await ui.find({ type: 'Text', text: /changed/ }))?.text).toBe('2 changed')
  expect((await ui.find({ type: 'Text', text: /unpushed/ }))?.text).toBe('1 unpushed')
  expect((await ui.find({ type: 'Text', text: /junior/ }))?.text).toMatch(/^⚙ junior · T2 format offsets · starting · now$/)
  expect((await ui.find({ type: 'Text', text: /code\.example\.org/ }))?.text).toBe(
    'code.example.org: no gh or tea login for this host',
  )
  await ui.unmount()
})
