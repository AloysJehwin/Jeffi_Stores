import type { IssueCard } from '@/lib/tasks/types'
import { CONTAINER_SEP, insertAt, type Placement } from '../board/board-logic'

// Pure backlog helpers: lists keyed by sprint id (or BACKLOG), moves between them, range selection.

export const BACKLOG = 'backlog'

/** Issues in rank order per section: a sprint id, or BACKLOG. */
export type Lists = Record<string, IssueCard[]>

export const sprintIdOf = (key: string) => (key === BACKLOG ? null : key)
export const sectionDropId = (key: string) => `section${CONTAINER_SEP}${key}`
export const sectionOfDropId = (id: string) => id.slice(id.lastIndexOf(CONTAINER_SEP) + CONTAINER_SEP.length)

export const sectionOf = (lists: Lists, id: string) => Object.keys(lists).find(k => lists[k].some(c => c.id === id)) ?? null

/** The lists after a move: the issue leaves its section and lands in `toKey` with its sprint set to match. */
export function relocate(lists: Lists, id: string, toKey: string, p: Placement): Lists {
  const fromKey = sectionOf(lists, id)
  const card = fromKey ? lists[fromKey].find(c => c.id === id) : undefined
  if (!fromKey || !card || !lists[toKey]) return lists
  const out = { ...lists, [fromKey]: lists[fromKey].filter(c => c.id !== id) }
  out[toKey] = insertAt(out[toKey], { ...card, sprintId: sprintIdOf(toKey) }, p)
  return out
}

export function replaceIn(lists: Lists, card: IssueCard): Lists {
  const key = sectionOf(lists, card.id)
  return key ? { ...lists, [key]: lists[key].map(c => (c.id === card.id ? { ...c, ...card } : c)) } : lists
}

export function appendTo(lists: Lists, key: string, card: IssueCard): Lists {
  return { ...lists, [key]: [...(lists[key] ?? []).filter(c => c.id !== card.id), card] }
}

/** Shift-click: every id between the last clicked one and this one, both included, in the order shown. */
export function rangeIds(order: string[], anchor: string | null, target: string): string[] {
  const a = anchor ? order.indexOf(anchor) : -1
  const b = order.indexOf(target)
  if (a < 0 || b < 0) return [target]
  return a < b ? order.slice(a, b + 1) : order.slice(b, a + 1)
}

export const pointsOf = (cards: IssueCard[]) => cards.reduce((n, c) => n + (c.storyPoints ?? 0), 0)

const pad = (n: number) => String(n).padStart(2, '0')
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
