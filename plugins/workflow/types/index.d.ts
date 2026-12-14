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
  /** The work it was asked for, which may be in another repository than its worktree: the session's own unmerged work, or else the attached one, when it was asked. In the session that asked, it belongs to this work unless that session's own work holds its worktree; in any other, only when no work holds its worktree. Absent for a question asked before this was kept. */
  work?: WorkRef | null
  /** The project file it is written to; absent while it lives in memory only. */
  file?: string
  /** Why writing it to a file failed, while it lives in memory only. */
  unsaved?: string
}

/** A piece of work as its registry names it: the path of the repository and the id of the item in it, `plan:<slug>` or `act:<branch>`. */
export type WorkRef = { repo: string; id: string }

/** The work a session shows: `auto` the newest unmerged work it registered, `item` the work it was attached to, `none` no work, so that what belongs to no work shows. */
export type Scope = { kind: 'auto' } | ({ kind: 'item' } & WorkRef) | { kind: 'none' }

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

/** Where the sidebar's pane is: docked, or a full view, the Reader or the Workbench, that takes the whole window. */
export type Seat = 'dock' | 'reader' | 'workbench'

/** A tab of the sidebar's pane; `inbox` is Needs you. */
export type Tab = 'work' | 'inbox' | 'tasks' | 'review'

declare module 'claude-code' {
  /** What the workflow plugin keeps in `$.state`. `setup` is the setup flow, in which `write_config` may be called while it is not closed. `expanded` holds the keys of the Needs you cards and the review lines the person unfolded, `parts` by key the part a long text was turned to, `focus` the key of the Needs you card that is open, `source` the keys of the items shown as their source text, `seat` the seat the person was last in, `ended` whether the engine ended a full view since a seat was last opened (kept so that a reload of the plugin knows it) and `tab` the tab they are on, which a full view goes back to, and `scope` the work the session shows and `asked` the questions this session asked itself, each as its worktree and its number on two lines. From before the one pane: the type `DockedPane` became `Tab`, the key `seatFrom` became `tab` (declared only so that the first run takes it over and retires it; do not use it), and the one pane is `workflow-work`. */
  interface PluginState {
    workflow: { questions: QuestionBook; asked: string[]; drafts: Draft[]; seen: SeenNotices; expanded: string[]; parts: Record<string, number>; focus: string | null; source: string[]; seat: Seat; ended: boolean; tab: Tab; scope: Scope; seatFrom?: string | null; setup: SetupFlow }
  }
}
