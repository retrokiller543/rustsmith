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

/** An answer the person wrote in the Needs you tab and has not sent yet, keyed by the item it answers. */
export type Draft = { key: string; answer: string }

declare module 'claude-code' {
  interface PluginState {
    /** `expanded` holds the keys of the Needs you items whose context the person unfolded. */
    workflow: { questions: QuestionBook; drafts: Draft[]; expanded: string[] }
  }
}
