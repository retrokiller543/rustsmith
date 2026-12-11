import type { On } from 'claude-code'

import { noticeInbox, refreshAfter } from '../inbox/register'
import { GATE_NAME, runGate } from './tool'

export function registerGateHooks(on: On) {
  on('tool.run', { tool: GATE_NAME }, async ($, e) => {
    await noticeInbox($)

    const reply = await runGate($, e as Record<string, unknown>)
    const note = await refreshAfter($)

    return reply.ok ? { result: `${reply.text}${note}` } : { deny: reply.reason }
  }).catch(($, e, next) => ({ deny: `gate failed: ${next.error.message}` }))
}
