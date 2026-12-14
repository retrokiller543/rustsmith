import type { InboxItem, InboxKind } from './collect'

/** The part of the Needs you tab an item is listed under. */
export type Section = 'decisions' | 'questions' | 'notifications'

/** The sections in the order the tab lists them, with their headings. */
export const SECTIONS: readonly { section: Section; heading: string }[] = [
  { section: 'decisions', heading: 'Decisions' },
  { section: 'questions', heading: 'Questions' },
  { section: 'notifications', heading: 'Notifications' },
]

const SECTION_OF: Record<InboxKind, Section> = {
  question: 'questions',
  plan: 'questions',
  manual: 'decisions',
  decision: 'decisions',
  approval: 'decisions',
  ready: 'decisions',
  consent: 'decisions',
  blocked: 'notifications',
  handoff: 'notifications',
  done: 'notifications',
}

/** The section a kind of item is listed under. */
export function sectionOf(kind: InboxKind): Section {
  return SECTION_OF[kind]
}

/** The entries of each section that has any, in the order of `SECTIONS`, each section keeping the order its entries came in; `kindOf` says what kind of item an entry is. */
export function sectioned<T>(entries: readonly T[], kindOf: (entry: T) => InboxKind): { section: Section; heading: string; entries: T[] }[] {
  return SECTIONS.map(({ section, heading }) => ({ section, heading, entries: entries.filter(entry => sectionOf(kindOf(entry)) === section) })).filter(group => group.entries.length > 0)
}

/** The items in the order the tab lists them: section by section. */
export function inTabOrder(items: readonly InboxItem[]): InboxItem[] {
  return sectioned(items, item => item.kind).flatMap(({ entries }) => entries)
}
