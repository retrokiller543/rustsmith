import type { On } from 'claude-code'

import { messageOf } from '../errors'
import { noticeInbox, refreshAfter } from '../inbox/register'
import { ASK_TOOL, settleDialogRows } from './dialog'
import { GATE_NAME, runGate } from './tool'

export function registerGateHooks(on: On) {
  on('tool.run', { tool: GATE_NAME }, async ($, e) => {
    await noticeInbox($)

    const reply = await runGate($, e as Record<string, unknown>)
    const note = await refreshAfter($)

    return reply.ok ? { result: `${reply.text}${note}` } : { deny: reply.reason }
  }).catch(($, e, next) => ({ deny: `gate failed: ${next.error.message}` }))

  on('tool.call', { tool: ASK_TOOL }, async ($, e, next) => {
    const result = await next(e)

    await settleDialogRows($, e, result).catch((error: unknown) => $.ui.toast(`A gate row answered in the dialog could not be settled: ${messageOf(error)}`))

    return result
  }).catch(($, e, next) => next(e))
}
