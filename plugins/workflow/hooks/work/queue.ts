/** Runs pieces of work one at a time, in the order they were given, so two of them never interleave. */
export type Serially = <T>(work: () => Promise<T>) => Promise<T>

/** A new queue: each piece waits for the one before it, and a failed piece does not stop the next. */
export function queue(): Serially {
  let last: Promise<unknown> = Promise.resolve()

  return work => {
    const run = last.then(work)

    last = run.catch(() => undefined)

    return run
  }
}
