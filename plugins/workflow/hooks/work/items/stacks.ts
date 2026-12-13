import { branchOf, parsePlan, prose, sectionOf, UNIT_ID } from '../plan'
import { isBranchName } from '../ship/input'
import type { PlanTask } from '../state'
import type { Stack } from './model'

const STACKS = '## Stacks'
/** A heading that reads "stacks" at any level and in any case. Global: use it with `match`. */
const STACKS_LIKE = /^ {0,3}#{1,6}[ \t]*stacks[ \t:#]*$/gim
const STACK_LINE = /^- \*\*(.+?)\*\*(.*)$/
const STACK_HEADER = /^(?::(?:\s*base `([^`]+)`)?)?$/
const NO_BRANCH_LINE = /^:\s*(.+)$/
const BRANCH_LINE = /^\s+(?:[-*]|\d+\.)\s+`([^`]+)`:\s*(.+)$/
const WHOLE_TASK = /^T\d+$/
/** How a text that means to name a task starts, in a form the readers know or not. */
const STARTS_LIKE_ID = /^T\d/i
const NO_BRANCH = 'no branch'
const NO_DEFAULT = 'the default branch of origin is not known here; name the base under ## Stacks as **Stack 1**: base `branch`, or run `git remote set-head origin --auto`'

/** What `## Stacks` lists before any check: its stacks with their branches, and the task IDs under **No branch**. */
type Listed = { stacks: Stack[]; noBranch: string[] }

/** Whether a task is a top-level task of the form `T<n>`, the only kind a branch has to hold. */
function isWhole(task: PlanTask): boolean {
  return task.parent === null && WHOLE_TASK.test(task.id)
}

/** The task IDs of a comma-separated list, or a message naming the first item that is not a task ID. */
function taskIds(list: string, line: string): string[] | string {
  const ids = list.split(',').map(id => id.trim())
  const bad = ids.find(id => !UNIT_ID.test(id))

  return bad === undefined ? ids : `"${bad}" is not a task ID in the line "${line}"`
}

/** The first item of a list that is in it more than once. */
function repeatedIn(items: readonly string[]): string | undefined {
  return items.find((item, at) => items.indexOf(item) !== at)
}

/** What keeps the task lines from being placed on branches, or null: a top-level task whose ID is not a plain `T<n>`, or an ID two lines have. Lines without an ID, such as Review, are left alone. */
function tasksProblem(tasks: readonly PlanTask[]): string | null {
  const unplain = tasks.find(task => task.parent === null && STARTS_LIKE_ID.test(task.id) && !WHOLE_TASK.test(task.id))
  const repeated = repeatedIn(tasks.map(task => task.id).filter(id => UNIT_ID.test(id)))

  if (unplain !== undefined) return `the task "${unplain.id}" needs a plain ID of its own, written **T1 — Title**`

  return repeated === undefined ? null : `the plan has more than one task "${repeated}"`
}

/** What keeps the branches of the stacks from being made, or null: an unknown default branch, a name git commands cannot take, a name used twice, or a base that is a branch of its own stack or a later one, so it is not there when the stack is started. */
function branchesProblem(stacks: readonly Stack[]): string | null {
  const names = stacks.flatMap(stack => stack.branches.map(branch => branch.name))
  const bases = stacks.map(stack => stack.base)
  const bad = [...bases, ...names].find(name => !isBranchName(name))
  const repeated = repeatedIn(names)
  const looped = stacks.find(stack => stack.branches.some(branch => branch.name === stack.base))
  const early = stacks.find((stack, at) => stacks.slice(at + 1).some(later => later.branches.some(branch => branch.name === stack.base)))

  if (bases.includes('')) return NO_DEFAULT

  if (bad !== undefined) return `"${bad}" is not a plain branch name`

  if (repeated !== undefined) return `the branch "${repeated}" is named twice`

  if (looped !== undefined) return `"${looped.base}" is both a branch and the base it would start from`

  return early === undefined ? null : `the base "${early.base}" of the stack "${early.name}" is a branch of a later stack; list that stack first`
}

/** The one stack a plan without `## Stacks` has: its `**Branch:**` line as the only branch, holding every top-level task. */
function fromBranchLine(text: string, defaultBase: string): Stack[] | string {
  const branch = branchOf(text)

  if (branch === null) return 'the plan has no ## Stacks section and no **Branch:** line, so no branch is named'

  const tasks = parsePlan('', text).tasks.filter(isWhole).map(task => task.id)

  if (tasks.length === 0) return 'the plan has no tasks'

  const stacks: Stack[] = [{ name: 'Stack 1', base: defaultBase, branches: [{ name: branch, tasks, worktree: null, pull: null }] }]

  return branchesProblem(stacks) ?? stacks
}

/** Reads the lines of `## Stacks` in order: a stack, a branch under the stack before it, or the **No branch** list; any other line is refused by name. */
function readLines(section: string, defaultBase: string): Listed | string {
  const stacks: Stack[] = []
  const noBranch: string[] = []
  let current: Stack | null = null

  for (const line of section.split('\n').filter(text => text.trim() !== '')) {
    const stack = STACK_LINE.exec(line)
    const branch = BRANCH_LINE.exec(line)

    if (stack !== null) {
      const name = stack[1]?.trim() ?? ''
      const rest = stack[2]?.trim() ?? ''

      if (name.toLowerCase() === NO_BRANCH) {
        const list = NO_BRANCH_LINE.exec(rest)

        if (list === null) return `the line "${line}" has no task list after **No branch**`

        const ids = taskIds(list[1] ?? '', line)

        if (typeof ids === 'string') return ids

        noBranch.push(...ids)
        current = null
      } else {
        const header = STACK_HEADER.exec(rest)

        if (header === null) return `the stack line "${line}" fits no form; write **Name**: base \`branch\`, or **Name** alone for the default base`

        current = { name, base: header[1] ?? defaultBase, branches: [] }
        stacks.push(current)
      }
    } else if (branch !== null) {
      if (current === null) return `the branch line "${line}" is not under a stack`

      const ids = taskIds(branch[2] ?? '', line)

      if (typeof ids === 'string') return ids

      current.branches.push({ name: branch[1] ?? '', tasks: ids, worktree: null, pull: null })
    } else {
      return `the line "${line}" fits no form of ## Stacks`
    }
  }

  return { stacks, noBranch }
}

/** Checks what `## Stacks` lists against the plan: every stack has branches that can be made, every task is a whole task placed once, and the `**Branch:**` line names the bottom branch, the first one of the first stack. */
function checkListed({ stacks, noBranch }: Listed, text: string): Stack[] | string {
  const tasks = parsePlan('', text).tasks
  const empty = stacks.find(stack => stack.branches.length === 0)
  const lists = [...stacks.flatMap(stack => stack.branches).map(branch => ({ place: `the branch "${branch.name}"`, ids: branch.tasks })), { place: '**No branch**', ids: noBranch }]
  const ids = lists.flatMap(list => list.ids)

  if (stacks.length === 0) return 'the ## Stacks section names no stack'

  if (empty !== undefined) return `the stack "${empty.name}" has no branches`

  for (const { place, ids: listed } of lists) {
    const repeated = repeatedIn(listed)

    if (repeated !== undefined) return `"${repeated}" is listed twice under ${place}`
  }

  for (const id of ids) {
    const task = tasks.find(candidate => candidate.id === id)

    if (task === undefined) return `"${id}" is not a task of the plan`

    if (task.parent !== null) return `"${id}" is a step; a branch holds whole tasks`

    if (ids.indexOf(id) !== ids.lastIndexOf(id)) return `"${id}" is under more than one branch`
  }

  const unplaced = tasks.filter(isWhole).find(task => !ids.includes(task.id))
  const branch = branchOf(text)
  const bottom = stacks[0]?.branches[0]?.name

  if (unplaced !== undefined) return `"${unplaced.id}" is under no branch; place it on a branch or list it under **No branch**`

  if (branch !== null && branch !== bottom) return `the **Branch:** line names "${branch}", not the bottom branch "${bottom}", the first one under ## Stacks`

  return branchesProblem(stacks) ?? stacks
}

/** The stacks a plan declares in `## Stacks`, each with its branches, and no worktree or pull request yet. With no heading that reads "stacks" outside fences, one stack of the `**Branch:**` line on `defaultBase`, which is '' when nobody knows the default branch. A refusal is a string that names what is wrong. */
export function parseStacks(text: string, defaultBase: string): Stack[] | string {
  const headings = (prose(text).match(STACKS_LIKE) ?? []).map(heading => heading.trimEnd())
  const problem = tasksProblem(parsePlan('', text).tasks)

  if (problem !== null) return problem

  if (headings.length === 0) return fromBranchLine(text, defaultBase)

  if (headings.length > 1 || headings[0] !== STACKS) return `the stacks are read from one heading, written ${STACKS}; the plan has ${headings.map(heading => `"${heading}"`).join(' and ')}`

  const listed = readLines(sectionOf(text, 'Stacks') ?? '', defaultBase)

  return typeof listed === 'string' ? listed : checkListed(listed, text)
}
