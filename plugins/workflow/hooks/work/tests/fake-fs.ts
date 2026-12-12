import { ROOT, TREE, type Host, type TestOn, type Trace } from './fixtures'

/**
 * Answers the `fs.*` events for a fake host: the files in `trace.files` and the folders the host names, with its
 * links (fixed, moving, or swapped in at a write), version numbers, and the failures the host asks for.
 */
export function fakeFs(on: TestOn, host: Host, trace: Trace) {
  const plans = host.plans ?? {}
  const versions = new Map<string, number>()
  let isRaced = false
  let isFlaked = false
  const failedWrites = new Set<string>()
  const versionOf = (path: string) => (trace.files.has(path) ? (versions.get(path) ?? 1) : 0)
  const moves = new Map<string, number>()
  const swapped = { isOn: false }
  const leading = (): [string, string][] => [
    ...Object.entries(host.moving ?? {}).map(([path, targets]): [string, string] => [path, targets[moves.get(path) ?? 0] ?? path]),
    ...(swapped.isOn && host.swapOnWrite !== undefined ? [[host.swapOnWrite.link, host.swapOnWrite.to] as [string, string]] : []),
  ]
  const ownLink = (path: string) => leading().find(([link]) => link === path)?.[1] ?? host.links?.[path]
  const realOf = (path: string) => {
    const above = leading()
      .filter(([link]) => path.startsWith(`${link}/`))
      .sort(([a], [b]) => b.length - a.length)[0]

    return ownLink(path) ?? (above === undefined ? path : `${above[1]}${path.slice(above[0].length)}`)
  }
  const isLinkAt = (path: string) => (ownLink(path) ?? path) !== path
  const within = (path: string) => (host.isWholeFs === true ? [...trace.files.keys(), ...Object.keys(host.dirs ?? {}), ...Object.keys(host.links ?? {})].filter(one => one.startsWith(`${path}/`)) : [])
  const isDirAt = (...paths: string[]) => paths.some(path => path === TREE || path === ROOT || host.dirs?.[path] !== undefined || within(path).length > 0)
  const entryAt = (folder: string, name: string) => {
    const path = `${folder}/${name}`
    const isLink = host.links?.[path] !== undefined

    return { name, kind: isLink ? ('other' as const) : isDirAt(path) ? ('dir' as const) : ('file' as const), size: 0, mtimeMs: 0, isLink }
  }
  const passOn = (path: string) => moves.set(path, Math.min((moves.get(path) ?? 0) + 1, (host.moving?.[path]?.length ?? 1) - 1))

  on('fs.list', (_, e) => {
    if ((host.unlistable ?? []).some(prefix => e.path.startsWith(prefix))) throw new Error(`list ${e.path} failed: EACCES`)

    const real = realOf(e.path)

    if (host.isWholeFs === true) {
      const children = new Set([...(host.dirs?.[real] ?? []), ...within(real).map(path => path.slice(real.length + 1).split('/')[0] ?? '')])

      if (!isDirAt(real)) throw new Error(`list ${e.path} failed: ENOENT`)

      return { value: [...children].map(name => entryAt(real, name)) }
    }

    const slugs = Object.keys(plans).filter(() => real === `${TREE}/docs/plans`)
    const names = [...slugs, ...(host.dirs?.[real] ?? [])]

    return { value: names.map(name => ({ name, kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false })) }
  })
  on('fs.exists', (_, e) => {
    const failure = host.existsFails?.[e.path]
    const real = realOf(e.path)

    if (failure !== undefined) return { deny: failure }

    return { value: trace.files.has(real) || host.dirs?.[real] !== undefined || within(real).length > 0 || (e.path.endsWith('/.git') && (host.gitDirs ?? []).includes(e.path.slice(0, -'/.git'.length))) }
  })
  on('fs.stat', (_, e) => {
    const real = realOf(e.path)
    const isDir = isDirAt(e.path, real)
    const failure = host.statFails?.[e.path] ?? (failedWrites.has(e.path) && e.resolve === true ? host.resolveFailsAfterTorn?.[e.path] : undefined)
    const resolution = e.resolve === true && !(host.unresolved ?? []).includes(e.path) ? { realPath: real } : {}

    if (failure !== undefined) return { deny: failure }

    if (!trace.files.has(real) && !isDir) return { deny: `stat ${e.path} failed: ENOENT` }

    if (e.resolve === true) passOn(e.path)

    return { value: { kind: isDir ? ('dir' as const) : ('file' as const), size: 0, mtimeMs: 0, isLink: isLinkAt(e.path), version: versionOf(real), ...resolution } }
  })
  on('fs.write', (_, e) => {
    swapped.isOn ||= host.swapOnWrite?.of === e.path

    const real = realOf(e.path)

    if ((host.unwritable ?? []).some(prefix => e.path.startsWith(prefix))) throw new Error(`read-only: ${e.path}`)

    if (isLinkAt(e.path)) return { deny: `write ${e.path} failed: ELOOP` }

    if (host.flaky === e.path && !isFlaked) {
      isFlaked = true

      throw new Error(`write ${e.path} failed: EBUSY`)
    }

    if (e.ifVersion !== undefined && host.concurrent?.path === e.path && !isRaced) {
      isRaced = true
      trace.files.set(e.path, host.concurrent.text)
      versions.set(e.path, versionOf(e.path) + 1)

      if (host.concurrent.rejects === true) throw new Error(`write ${e.path} failed: ELOCKED`)

      return { value: { isSet: false, version: versionOf(e.path) } }
    }

    if (e.ifVersion !== undefined && e.ifVersion !== versionOf(real)) return { value: { isSet: false, version: versionOf(real) } }

    versions.set(real, versionOf(real) + 1)
    trace.files.set(real, e.text)

    if ((host.torn ?? []).some(prefix => e.path.startsWith(prefix))) {
      failedWrites.add(e.path)

      throw new Error(`write ${e.path} failed: ENOSPC`)
    }

    return { value: e.ifVersion === undefined ? undefined : { isSet: true, version: versionOf(real) } }
  })
  on('fs.rename', (_, e) => {
    if ((host.unmovable ?? []).some(prefix => e.to.startsWith(prefix))) throw new Error(`rename ${e.from} failed: EXDEV`)

    const moved = trace.files.get(e.from)

    if (moved === undefined) throw new Error(`no file ${e.from}`)

    trace.files.set(e.to, moved)
    trace.files.delete(e.from)

    return { value: undefined }
  })
  on('fs.remove', (_, e) => {
    const above = e.path.slice(0, e.path.lastIndexOf('/'))

    if ((host.unremovable ?? []).includes(e.path)) return { deny: `remove ${e.path} failed: EACCES` }

    if (host.isWholeFs === true && within(e.path).length > 0) return { deny: `remove ${e.path} failed: ENOTEMPTY` }

    if (host.isWholeFs === true && !trace.files.has(e.path) && !isDirAt(e.path) && host.links?.[e.path] === undefined) return { deny: `remove ${e.path} failed: ENOENT` }

    if (host.isWholeFs === true) {
      host.dirs = { ...host.dirs, [above]: host.dirs?.[above] ?? [] }
      delete host.dirs[e.path]
    }

    if (host.links?.[e.path] !== undefined) {
      delete host.links[e.path]

      return { value: undefined }
    }

    trace.files.delete(e.path)

    return { value: undefined }
  })
  on('fs.read', (_, e) => {
    const real = realOf(e.path)
    const written = trace.files.get(real)
    const slug = Object.keys(plans).find(one => real === `${TREE}/docs/plans/${one}/plan.md`)

    if (written !== undefined && (host.unreadable ?? []).some(prefix => e.path.startsWith(prefix))) throw new Error(`read ${e.path} failed: EBUSY`)

    if (written !== undefined) return { value: written }

    if (slug === undefined) throw new Error(`no file ${e.path}`)

    return { value: plans[slug] ?? '' }
  })
}
