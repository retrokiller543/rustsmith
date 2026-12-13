/** How a question is answered: one option, several options, yes or no, or free text. */
export type AnswerKind = 'choice' | 'multi' | 'confirm' | 'text'

/** An answer an agent offers: a short label, the Markdown that explains it, and whether the agent recommends it. */
export type Option = { label: string; detail: string; isRecommended: boolean }

/** A question an agent left for the person in the Needs you tab, without stopping its work. `options` are the answers the agent offers, in the order given; the person may also write their own. */
export type Question = {
  id: string
  text: string
  context: string
  /** The worktree it is about, when the agent named one. */
  worktree: string | null
  options: Option[]
  answer: AnswerKind
  askedAt: number
  /** The project file it is written to; absent while it lives in memory only. */
  file?: string
  /** Why writing it to a file failed, while it lives in memory only. */
  unsaved?: string
}

/** A held question that was given a new number when it was saved, because its own was taken in the file. */
export type Renumbered = { worktree: string | null; from: string; to: string }

/** The open questions of the session and the next question number. */
export type QuestionBook = {
  next: number
  open: Question[]
  /** What the agent has to be told in its next reply, such as a question that was given a new number. */
  notices?: string[]
  /** Questions the agent still knows by their old number, so a close by it is refused until the new one is closed. */
  renamed?: Renumbered[]
}

/** An answer the person is writing in the Needs you tab and has not sent yet, keyed by the item it answers: an option picked (or, for a multiple choice, the options in `picks`), a note, or both. */
export type Draft = { key: string; choice: string | null; note: string; picks?: string[] }

/** The notices of finished work the person pressed Seen on, by key; a plain list of keys is how it was kept before it had a version. */
export type SeenNotices = { version: 1; keys: string[] }

/** The setup flow: closed, opened by `/work setup`, opened by the skill and waiting for the wake-up after its turn, or opened by the skill and woken. */
export type SetupFlow = 'closed' | 'command' | 'skill' | 'woken'

/** Where the person is: in the docked panes, or in a full seat, the Reader or the Workbench. */
export type Seat = 'dock' | 'reader' | 'workbench'

/** A pane of the sidebar, docked as a tab: what a full seat is opened from and goes back to. */
export type DockedPane = 'workflow-inbox' | 'workflow-work' | 'workflow-review' | 'workflow-tasks'

declare module 'claude-code' {
  /** What the workflow plugin keeps in `$.state`. `setup` is the setup flow, in which `write_config` may be called while it is not closed. `expanded` holds the keys of the Needs you cards and the review lines the person unfolded, `parts` by key the part a long text was turned to, `focus` the key of the Needs you card that is open, `source` the keys of the items shown as their source text, `seat` the seat the person was last in and `seatFrom` the docked pane that a full seat goes back to and `seatBack` the seat the Reader goes back to, the dock or the Workbench. */
  interface PluginState {
    workflow: { questions: QuestionBook; drafts: Draft[]; seen: SeenNotices; expanded: string[]; parts: Record<string, number>; focus: string | null; source: string[]; seat: Seat; seatFrom: DockedPane; seatBack: Seat; setup: SetupFlow }
  }
}
