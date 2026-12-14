import type { EngineInterface } from 'claude-code'

import { codeSpan } from './ship/model'

/** The checkout a message is about: its branch, null on a detached HEAD, and its path. */
export type Target = { branch: string | null; worktree: string }

/**
 * What a button of the panel asks the lead to do, in the person's name: run the review of a checkout
 * again, run the first review of one that has none, open a review gate on it, clean up a finished work item, or take over one whose session is gone, each named as the work tool
 * names it. A button only sends this; it never runs the work itself.
 */
export type LeadMessage = ({ kind: 'first-review' } & Target) | ({ kind: 'run-review' } & Target) | ({ kind: 'open-gate' } & Target) | { kind: 'clean-up'; name: string } | { kind: 'take-over'; name: string }

/** The checkout as a message names it, its branch and path each as a code span of one line. */
function named({ branch, worktree }: Target): string {
  return `${branch === null ? 'the detached HEAD' : `the branch ${codeSpan(branch)}`} in ${codeSpan(worktree)}`
}

/** The fixed text of a message; a branch, path or name an agent or a record supplied goes through `safeLine`, which `codeSpan` applies. */
export function leadText(message: LeadMessage): string {
  switch (message.kind) {
    case 'first-review':
      return `Please run workflow:review on ${named(message)}.`
    case 'run-review':
      return `Please run workflow:review again on ${named(message)}.`
    case 'open-gate':
      return `Please open a review gate with workflow:review-gate on ${named(message)}.`
    case 'clean-up':
      return `Please clean up the work item ${codeSpan(message.name)}: call the work tool with action cleanup.`
    case 'take-over':
      return `Please take over the work item ${codeSpan(message.name)}, whose session is gone: call the work tool with action take-over.`
  }
}

/** Sends the lead the message as if the person had typed it. Rejects when the engine takes no prompt. */
export async function tellLead($: EngineInterface, message: LeadMessage) {
  await $.prompt.submit({ text: leadText(message), asUser: true })
}
