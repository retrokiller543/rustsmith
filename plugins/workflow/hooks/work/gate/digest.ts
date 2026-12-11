import type { EngineInterface } from 'claude-code'

import { fieldsOf, listOf, replaceByKeyAndBranch, updateStore } from '../decisions'
import type { Records } from '../records'
import type { Checkout } from '../state'

/** The record the gate tool writes and keeps a digest of. */
export const GATE_RECORD = 'gate.json'

/** The SHA-256 of the `gate.json` the gate tool last wrote for one branch; `key` names the record, so entries merge like the mod's other per-branch entries. */
export type GateDigest = { key: string; branch: string | null; digest: string }

const kept = new Map<string, GateDigest[]>()

export function gateDigestsKey(repo: string): string {
  return `workflow:gate:${repo}`
}

export function parseGateDigests(raw: unknown): GateDigest[] {
  return listOf(raw, 'gates').flatMap(item => {
    const { key, branch, digest } = fieldsOf(item)

    if (typeof key !== 'string' || typeof digest !== 'string') return []

    if (branch !== null && typeof branch !== 'string') return []

    return [{ key, branch, digest }]
  })
}

function digestOf(digests: readonly GateDigest[], branch: string | null): string | null {
  return digests.find(entry => entry.key === GATE_RECORD && entry.branch === branch)?.digest ?? null
}

/** Keeps the digest of the `gate.json` about to be written for a branch, in the mod's own store, which no agent can write; rejects after the last try. */
export async function keepGateDigest($: EngineInterface, repo: string, branch: string | null, digest: string): Promise<void> {
  const record = await updateStore($, gateDigestsKey(repo), { what: `the gate records of ${repo}`, lost: 'the gate was not written' }, held => ({
    version: 1,
    gates: replaceByKeyAndBranch(parseGateDigests(held), [{ key: GATE_RECORD, branch, digest }]),
  }))

  kept.set(repo, record.gates)
}

/** The digest of the `gate.json` the gate tool last wrote for a branch, read from the store; null when it wrote none. */
export async function gateDigestIn($: EngineInterface, repo: string, branch: string | null): Promise<string | null> {
  return digestOf(parseGateDigests(await $.store.get(gateDigestsKey(repo))), branch)
}

/** Reads a repository's gate digests into the cache that `writtenGate` checks against. */
export async function loadGateDigests($: EngineInterface, repo: string): Promise<void> {
  kept.set(repo, parseGateDigests(await $.store.get(gateDigestsKey(repo))))
}

/** A checkout's gate when the gate tool wrote its `gate.json` as it is; null for no gate and for one written or edited by anything else. */
export function writtenGate(checkout: Checkout): Records['gate'] {
  const { gate } = checkout.records

  return gate !== null && gate.digest === digestOf(kept.get(checkout.repo) ?? [], checkout.branch) ? gate : null
}
