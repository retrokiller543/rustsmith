import type { PromptComposeSection } from 'claude-code'

/** The id of the section that tells the lead where its questions go. */
export const STANDING_ID = 'workflow:asking'

/** The standing instruction on asking, the same in every prompt: at most 60 words. */
export const STANDING_TEXT = 'Open plan questions and any question that does not block the work go in Needs you through ask_user. AskUserQuestion is only for an answer the work cannot go on without, or a quick choice on what the person said. Never ask about findings, plan approval, commits, pushes or pull requests: mods ask those. Never end a reply on a question.'

const STANDING: PromptComposeSection = { id: STANDING_ID, text: STANDING_TEXT, scope: 'session' }

/** The sections with the asking section last, once: an earlier copy of it is dropped first. */
export function withStanding(sections: readonly PromptComposeSection[]): PromptComposeSection[] {
  return [...sections.filter(section => section.id !== STANDING_ID), STANDING]
}
