/** What a grant lets the session do without asking again. */
export type GrantAction = 'comment' | 'push' | 'commit' | 'open-pr' | 'create-issue'

/** What a grant applies to: the pull requests this session watches, one pull request or issue, a branch, or a repository. */
export type GrantTarget =
  | { kind: 'watched' }
  | { kind: 'pull'; repo: string; number: number }
  | { kind: 'issue'; repo: string; number: number }
  | { kind: 'branch'; repo: string; branch: string }
  | { kind: 'repo'; repo: string }

/** How long a grant lasts: one matching command, or the rest of the session. */
export type GrantSpan = 'once' | 'session'

/** One approval the person gave for this session. */
export type Grant = {
  id: string
  action: GrantAction
  target: GrantTarget
  span: GrantSpan
  /** The person's words, as the grant tool recorded them. */
  note: string
  grantedAt: number
  uses: number
}

/** One command a grant let through. */
export type GrantUse = { grantId: string; at: number; summary: string }

/** Every grant of the session and the latest uses, newest last. */
export type GrantBook = { next: number; grants: Grant[]; uses: GrantUse[] }

declare module 'claude-code' {
  interface PluginState {
    forge: { book: GrantBook }
  }
}
