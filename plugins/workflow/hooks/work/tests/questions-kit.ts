import { ask, openInbox } from './inbox-kit'
import { BRANCH, fakeHost, ROOT, startSession, TREE, type TestEngine, type TestOn } from './fixtures'

export const PLAN = ['# Tz', '', `**Branch:** ${BRANCH}`, '', '## Open questions', '', '- Keep the flag? (user)', '', '## Tasks', '', '- [ ] **T1 — parse**'].join('\n')
export const IN_PLAN = `${TREE}/docs/plans/2026-12-05-tz/questions.md`
export const FALLBACK = `${TREE}/docs/plans/questions/feat+42-tz.md`
export const ELSEWHERE = `${ROOT}/docs/plans/questions/main.md`
export const HOST = { commands: { 'gh auth status': { exitCode: 1 }, 'tea logins list': { stdout: '[]' } } }

/** A questions file as a person or another session left it: one open question, one answered. */
export const FILE = [
  '# Questions',
  '',
  '## Open questions',
  '',
  '- **Q4** (asked 2026-12-10): Does select-all cover only the current page?',
  '  Options: current page · all matching rows',
  '  Context: affects the Table selection model in T3.',
  '- **Q5** (asked 2026-12-10): Old one?',
  '  Answered: yes (2026-12-10)',
  '',
].join('\n')

/** A session whose held `Q1` was saved as `Q6`, because another session wrote its own `Q1` to the file first; what the host holds afterwards. */
export async function renumbered($: TestEngine, on: TestOn) {
  const unwritable = [`${TREE}/docs`]
  const trace = fakeHost(on, { ...HOST, unwritable })

  await startSession($)
  await ask($, 'Ship it?', { worktree: TREE })
  unwritable.length = 0
  trace.files.set(FALLBACK, FILE.replace('Q4', 'Q1'))
  await openInbox($).then(ui => ui.unmount())

  return trace
}
