/** Something the watch stores is there but cannot be used; nothing of it was changed. The message tells the person what to do. */
export abstract class StoredProblem extends Error {}

/** It is in a version this code does not read, which a newer version of the plugin may have written. */
export class NewerVersionError extends StoredProblem {
  constructor(readonly what: string) {
    super(`${what} in a version this version of the workflow plugin does not read, so a newer one may have written it; nothing was changed. Update the workflow plugin.`)
  }
}

/** A file that exists cannot be read or does not hold what it should, as one that is half written; `remedy` is what makes the watch go on. */
export class UnreadableError extends StoredProblem {
  constructor(
    readonly path: string,
    what: string,
    remedy: string,
  ) {
    super(`${what} cannot be read; nothing was changed. ${remedy}: ${path}`)
  }
}

/** Throws a `NewerVersionError` unless a stored version is the known one or missing, which is how everything was written before versions were. */
export function requireVersion(version: unknown, known: number, what: string) {
  if (version !== undefined && version !== known) throw new NewerVersionError(what)
}

/** What a read answers, or its `StoredProblem` as a value; any other failure rejects. */
export async function orProblem<T>(read: Promise<T>): Promise<T | StoredProblem> {
  return read.catch((error: unknown) => {
    if (error instanceof StoredProblem) return error

    throw error
  })
}
