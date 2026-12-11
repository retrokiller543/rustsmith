import type { Decision } from '../decisions'

/** The lowest word overlap at which a past decision counts as the same question. */
const SIMILAR_AT_LEAST = 0.5

/** The shorthand a similar past answer is offered under on the Needs you item. */
const SAME_AS_BEFORE = 'Same as before: '

/** The distinct words of three or more letters or digits in a text, lowercased. */
export function words(text: string): Set<string> {
  const tokens = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

  return new Set(tokens.filter(token => token.length >= 3))
}

/** Share of words two sets have in common: the overlap over the union, 0 when both are empty. */
export function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  const union = new Set([...a, ...b])

  if (union.size === 0) return 0

  const shared = [...a].filter(word => b.has(word)).length

  return shared / union.size
}

/**
 * The past decision on the same rule whose question is most like this one, if any reaches the threshold.
 * A tie goes to the later entry.
 */
export function similarDecision<T extends Pick<Decision, 'kind' | 'id' | 'question'>>(rule: string, question: string, past: readonly T[]): T | null {
  const own = words(question)
  let best: T | null = null
  let bestScore = 0

  for (const decision of past) {
    if (decision.kind !== 'review' || decision.id !== rule) continue

    const score = jaccard(own, words(decision.question))

    if (score >= SIMILAR_AT_LEAST && score >= bestScore) {
      best = decision
      bestScore = score
    }
  }

  return best
}

/** The answer as the Needs you item shows it when it is offered again: prefixed once, however often it was prefixed before. */
export function sameAsBefore(answer: string): string {
  let text = answer

  while (text.startsWith(SAME_AS_BEFORE)) text = text.slice(SAME_AS_BEFORE.length)

  return `${SAME_AS_BEFORE}${text}`
}
