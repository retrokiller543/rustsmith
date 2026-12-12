import type { EngineInterface } from 'claude-code'

import { fieldsOf } from '../decisions'
import { messageOf } from '../errors'
import { configDir } from '../watch/files'

/** A process that runs a session, as Claude Code lists it: the session, its process, and the machine or container the process number belongs to. */
type Running = { sessionId: string; pid: number; pidDomain: string }

const DIR = 'sessions'
const ENTRY = /\.json$/
const NO_PROCESS_EXIT = 1
const TIMEOUT_MS = 20_000

/** The sessions listed in the configuration directory, one file for each process. Rejects when the folder or one entry cannot be read, since the session asked about could be the one left out. */
async function runningSessions($: EngineInterface): Promise<Running[]> {
  const folder = `${await configDir($)}/${DIR}`
  const names = (await $.fs.list(folder)).map(entry => entry.name).filter(name => ENTRY.test(name))

  return Promise.all(
    names.map(async name => {
      const { sessionId, pid, pidDomain } = fieldsOf(JSON.parse(await $.fs.read(`${folder}/${name}`)))

      if (typeof sessionId !== 'string' || typeof pidDomain !== 'string' || typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) throw new Error(`${folder}/${name} does not read as a session`)

      return { sessionId, pid, pidDomain }
    }),
  )
}

/** Whether no process has this number on this machine; rejects when `ps` cannot say. */
async function isProcessGone($: EngineInterface, pid: number): Promise<boolean> {
  const { exitCode, stdout, stderr } = await $.process.run(['ps', '-p', String(pid), '-o', 'pid='], { timeoutMs: TIMEOUT_MS })

  if (exitCode === 0 && stdout.trim() === String(pid)) return false

  if (exitCode === NO_PROCESS_EXIT && stdout.trim() === '' && stderr.trim() === '') return true

  throw new Error(`ps could not say whether process ${pid} runs`)
}

async function runningReason($: EngineInterface, session: string): Promise<string | null> {
  const listed = await runningSessions($)
  const own = await $.session.id()
  const mine = listed.find(one => one.sessionId === own)

  if (mine === undefined) return 'nobody can tell whether the other session still runs, since this one is not in the list of sessions either'

  for (const { pid, pidDomain } of listed.filter(one => one.sessionId === session)) {
    if (pidDomain !== mine.pidDomain) return 'the other session is listed on another machine, where nobody can tell from here whether it still runs'

    if (!(await isProcessGone($, pid))) return 'the other session still runs'
  }

  return null
}

/**
 * Why a session does not count as gone, or null when it is: Claude Code lists no process for it, or only ones that
 * ended without taking their entry away. The list is Claude Code's own and not part of the plugin API, so it is
 * believed only while it names this very session; a list that is missing, reads otherwise or is of another machine is
 * a reason, never a guess. A number that another process has by now counts as running.
 */
export async function notGoneReason($: EngineInterface, session: string): Promise<string | null> {
  return runningReason($, session).catch((error: unknown) => `nobody can tell whether the other session still runs: ${messageOf(error)}`)
}
