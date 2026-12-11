/** A repository on a forge, read from a git remote URL. */
export type Origin = { host: string; owner: string; repo: string }

const SCP_LIKE = /^(?:[^@/]+@)?([^:/]+):(?!\/)(.+)$/

function splitPath(host: string, path: string): Origin | null {
  const parts = path
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/, '')
    .split('/')
  const repo = parts.pop()
  const owner = parts.join('/')

  if (repo === undefined || repo === '' || owner === '') return null

  return { host: host.toLowerCase(), owner, repo }
}

/** `host/owner/repo` as `parseOrigin` read it (the host lowercased, the owner and repo as written); compare names in lowercase. */
export function originName(origin: Origin): string {
  return `${origin.host}/${origin.owner}/${origin.repo}`
}

export function parseOrigin(url: string): Origin | null {
  const trimmed = url.trim()
  const scp = SCP_LIKE.exec(trimmed)
  let parsed: URL

  if (scp !== null && !trimmed.includes('://')) {
    const [, host, path] = scp

    return host === undefined || path === undefined ? null : splitPath(host, path)
  }

  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }

  return splitPath(parsed.hostname, parsed.pathname)
}

/** Reads a repository named as `host/owner/repo` or as any remote URL `parseOrigin` takes. */
export function parseRepo(name: string): Origin | null {
  const trimmed = name.trim()
  const isUrl = trimmed.includes('://') || SCP_LIKE.test(trimmed)

  return parseOrigin(isUrl ? trimmed : `https://${trimmed}`)
}
