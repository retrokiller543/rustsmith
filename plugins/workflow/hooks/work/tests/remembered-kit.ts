import type { Host, TestOn } from './fixtures'
import { manualKey } from './inbox-kit'
import { EXCLUDE, fakeHost, TREE, WORKTREE_COMMANDS } from './fixtures'

export const RECORDS = `${TREE}/.tasks/feat+42-tz`
export const DECISIONS = `${RECORDS}/decisions.json`
export const QUESTION = 'new retry path has no test — decide whether it needs one'
export const MANUAL = manualKey('GENERAL-18', 'src/tz.rs', QUESTION)

/** A review of the worktree whose one line is GENERAL-18 on src/tz.rs, marked manual and asking `text`, about `line` when given. */
export function manualReview(text: string, line?: number) {
  return {
    version: 1,
    head: 'abc',
    fingerprint: 'f',
    at: '2026-12-10T16:40:00Z',
    scope: 'working tree',
    verdict: 'failing',
    results: [{ id: 'GENERAL-18', by: 'rules:reviewer', status: 'manual', file: 'src/tz.rs', line, text }],
  }
}

export const REVIEW = manualReview(QUESTION)
export const STORE_KEY = 'workflow:decisions:/work/app'
export const REMEMBERED = {
  version: 1,
  decisions: [
    {
      key: 'review:GENERAL-18:src/sync.rs',
      kind: 'review',
      id: 'GENERAL-18',
      subject: 'src/sync.rs',
      question: 'retry path has no test — decide whether it needs one',
      answer: 'ignore',
      at: '2026-12-09T10:00:00Z',
      branch: 'feat/7-sync',
    },
  ],
}

/** A host whose worktree holds a review with one manual line; `extra` adds to it. */
export function reviewHost(on: TestOn, extra: Partial<Host> = {}) {
  return fakeHost(on, {
    commands: WORKTREE_COMMANDS,
    ...extra,
    files: { [EXCLUDE]: '\n', [`${RECORDS}/review.json`]: JSON.stringify(REVIEW), ...extra.files },
  })
}
