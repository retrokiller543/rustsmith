/** What went wrong, as a sentence fragment: an error's message, or the thrown value as text. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** The cause given for a hook that failed without a message of its own: the engine stopped it for taking too long. */
export const TOO_LONG = 'it took too long'
