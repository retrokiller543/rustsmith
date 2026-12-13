import type { EngineInterface } from 'claude-code'

/** What went wrong, as a sentence fragment: an error's message, or the thrown value as text. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** The cause given for a hook that failed without a message of its own: the engine stopped it for taking too long. */
export const TOO_LONG = 'it took too long'

/** Waits for what a control or a hook started, which nothing else does: a failure is told to the person in a toast, who would see nothing happen. */
export async function orTell($: EngineInterface, problem: string, work: Promise<unknown>) {
  await work.catch((error: unknown) => $.ui.toast(`${problem}: ${messageOf(error)}`))
}
