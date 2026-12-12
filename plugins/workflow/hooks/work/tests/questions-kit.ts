import { ask, openInbox } from './inbox-kit'
import { COMMON_DIR_REPLY, fakeHost, NO_FORGE, ROOT, TREE, type TestEngine, type TestOn } from './fixtures'
import { startSession } from './session-kit'

export const QUESTIONS = `${TREE}/.tasks/feat+42-tz/questions.md`
export const ELSEWHERE = `${ROOT}/.tasks/main/questions.md`
export const HOST = {
  commands: { ...NO_FORGE, ...COMMON_DIR_REPLY },
}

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
  const unwritable = [`${TREE}/.tasks`]
  const trace = fakeHost(on, { ...HOST, unwritable })

  await startSession($)
  await ask($, 'Ship it?', { worktree: TREE })
  unwritable.length = 0
  trace.files.set(QUESTIONS, FILE.replace('Q4', 'Q1'))
  await openInbox($).then(ui => ui.unmount())

  return trace
}
