const PLAN_FILE = /\/docs\/plans\/[^/]+\/plan\.md$/

/** An absolute path with its `.` and `..` segments and repeated slashes collapsed; `..` at the root stays at the root. */
export function collapsePath(path: string): string {
  const kept: string[] = []

  for (const part of path.split('/')) {
    if (part === '..') kept.pop()
    else if (part !== '' && part !== '.') kept.push(part)
  }

  return `/${kept.join('/')}`
}

/** Whether a path ends in `/docs/plans/<slug>/plan.md`, wherever that sits. */
export function isPlanFile(path: string): boolean {
  return PLAN_FILE.test(path)
}

/** Whether a collapsed path is `<checkout>/docs/plans/<slug>/plan.md`. */
export function isPlanIn(path: string, checkout: string): boolean {
  return path.startsWith(checkout) && PLAN_FILE.exec(path)?.index === checkout.length
}
