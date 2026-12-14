import type { Reply } from './fixtures'

/** The reply of a fake `gh pr list` as the real one gives it with `--author`: the pull requests of branches whose name begins with what `--head` names, the first `--limit` of them, and all of them without `--head`. Any other command, a failed reply or one that is not a list passes as it is. */
export function listedForHead(line: string, reply: Reply): Reply {
  const [, head, limit] = /^gh pr list .*--head (\S+) .*--limit (\d+)/.exec(line) ?? []

  if (head === undefined || limit === undefined || reply.stdout === undefined || (reply.exitCode ?? 0) !== 0) return reply

  const listed: unknown = JSON.parse(reply.stdout)

  return Array.isArray(listed) ? { ...reply, stdout: JSON.stringify(listed.filter(pull => pull.branch.startsWith(head)).slice(0, Number(limit))) } : reply
}
