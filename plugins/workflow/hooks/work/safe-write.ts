import type { EngineInterface } from 'claude-code'

import { messageOf } from './errors'

/**
 * Writes a file whole through a temporary file beside it, so a reader never sees half of it; null when it is in place, or why it is not.
 * Nothing is followed: a leftover temporary file is removed first, the new one is made only where nothing is, and `check`, which answers a
 * reason to stop or null, runs before the write and again before the move. Whatever stops the move, the temporary file is removed once this
 * call may have made it, and left alone when something else made it. `what` names the file in the reason for a temporary file someone else made.
 */
export async function writeChecked($: EngineInterface, path: string, text: string, what: string, check: () => Promise<string | null>): Promise<string | null> {
  const temporary = `${path}.tmp`
  let isMine = false

  try {
    const before = await check()

    if (before !== null) return before

    await $.fs.remove(temporary).catch(() => undefined)

    isMine = true

    if (!(await $.fs.write(temporary, text, { ifVersion: 0 })).isSet) {
      isMine = false

      return `${temporary} was made by something else while ${what} was written.`
    }

    const after = await check()

    if (after !== null) return after

    await $.fs.rename(temporary, path)

    isMine = false

    return null
  } catch (error) {
    return messageOf(error)
  } finally {
    if (isMine) await $.fs.remove(temporary).catch(() => undefined)
  }
}
