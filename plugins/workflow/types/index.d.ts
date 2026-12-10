/** A question an agent left for the person in the Needs you tab, without stopping its work. */
export type Question = {
  id: string
  text: string
  context: string
  /** The worktree it is about, when the agent named one. */
  worktree: string | null
  /** Answers the agent offers; the person may also write their own. */
  options: string[]
  askedAt: number
}

/** The open questions of the session and the next question number. */
export type QuestionBook = { next: number; open: Question[] }

declare module 'claude-code' {
  interface PluginState {
    workflow: { questions: QuestionBook }
  }
}
