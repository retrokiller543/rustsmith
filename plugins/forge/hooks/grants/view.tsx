import type { EngineInterface } from 'claude-code'

import type { Grant, GrantBook } from '../../types'
import { describeTarget } from './model'

/** The elements a surface lends the pane. */
type Elements = ReturnType<EngineInterface['ui']['resolve']>

/** What the pane's buttons do. */
export type PaneActions = { revoke: (ids: string[] | null) => void }

const USES_SHOWN = 8

export function grantLine(grant: Grant): string {
  const used = grant.uses === 0 ? '' : ` · used ${grant.uses}`

  return `${grant.id} ${grant.action} · ${describeTarget(grant.target)} · ${grant.span}${used}`
}

export function listText(current: GrantBook): string {
  if (current.grants.length === 0) return 'No grants this session.'

  return current.grants.map(grant => `${grantLine(grant)}\n  "${grant.note}"`).join('\n')
}

export function statusText(current: GrantBook): string | undefined {
  const count = current.grants.length

  return count === 0 ? undefined : `${count} grant${count === 1 ? '' : 's'}`
}

export function drawPane({ Box, Text, Button }: Elements, current: GrantBook, actions: PaneActions) {
  const uses = current.uses.slice(-USES_SHOWN).reverse()

  return (
    <Box flexDirection="column">
      {current.grants.length === 0 && (
        <Text dimColor>No grants. Ask Claude for one, or type /grants add comment watched.</Text>
      )}
      {current.grants.map(grant => (
        <Box flexDirection="column" marginBottom={1}>
          <Text>{grantLine(grant)}</Text>
          <Text dimColor>  "{grant.note}"</Text>
          <Button key={`revoke-${grant.id}`} label={`Revoke ${grant.id}`} onPress={() => actions.revoke([grant.id])} />
        </Box>
      ))}
      {current.grants.length > 1 && <Button key="revoke-all" label="Revoke all" onPress={() => actions.revoke(null)} />}
      {uses.length > 0 && <Text bold>Recent uses</Text>}
      {uses.map(use => (
        <Text dimColor>
          {use.grantId} {use.summary}
        </Text>
      ))}
    </Box>
  )
}
