import { PRIORITIES, type BoardColumn, type IssueCard, type MoveInput, type Person, type Priority, type Swimlane, type TaskProject } from '@/lib/tasks/types'

// Pure helpers for the board and the backlog: optimistic moves, filters, lanes, due tones. No React.

/** Drop containers (columns, sections) carry this in their id; card and row ids are uuids. */
export const CONTAINER_SEP = '::'
export const isContainerId = (id: unknown) => String(id).includes(CONTAINER_SEP)

export interface Placement {
  beforeId?: string | null
  afterId?: string | null
}

/** Neighbours for a card dropped at index `at` of a list that no longer holds it. */
export function between(ids: string[], at: number): { beforeId: string | null; afterId: string | null } {
  return { beforeId: ids[at - 1] ?? null, afterId: ids[at] ?? null }
}

/** Where a drop lands in the target list as shown (holding the dragged id when it started there): over a card
 *  (below its middle = after it) or over the list itself (`overId` null = at the end). Null when nothing moves. */
export function dropPlacement(list: string[], id: string, overId: string | null, below: boolean): { beforeId: string | null; afterId: string | null } | null {
  if (overId === id) return null
  const ids = list.filter(x => x !== id)
  const same = ids.length !== list.length
  const target = overId ? (same ? list.indexOf(overId) : ids.indexOf(overId)) : -1
  // In its own list a card takes the place of the one it is over (dnd-kit's arrayMove); elsewhere it goes before or after it.
  const at = target < 0 ? ids.length : same ? target : target + (below ? 1 : 0)
  const place = between(ids, at)
  if (same) {
    const i = list.indexOf(id)
    if ((list[i - 1] ?? null) === place.beforeId && (list[i + 1] ?? null) === place.afterId) return null
  }
  return place
}

/** The list with `card` placed after beforeId, else before afterId, else at the end. */
export function insertAt(list: IssueCard[], card: IssueCard, p: Placement): IssueCard[] {
  const rest = list.filter(c => c.id !== card.id)
  const b = p.beforeId ? rest.findIndex(c => c.id === p.beforeId) : -1
  const a = p.afterId ? rest.findIndex(c => c.id === p.afterId) : -1
  const at = b >= 0 ? b + 1 : a >= 0 ? a : rest.length
  return [...rest.slice(0, at), card, ...rest.slice(at)]
}

/** The board after a move: the card leaves its column and lands in the target one; totals follow. */
export function applyMove(columns: BoardColumn[], id: string, move: MoveInput): BoardColumn[] {
  const from = columns.find(c => c.issues.some(i => i.id === id))
  const card = from?.issues.find(i => i.id === id)
  if (!from || !card) return columns
  const to = columns.find(c => c.status.id === (move.statusId ?? from.status.id))
  if (!to) return columns
  const moved: IssueCard = { ...card, statusId: to.status.id, statusCategory: to.status.category }
  return columns.map(c => {
    if (c === to) return { ...c, issues: insertAt(c.issues, moved, move), total: c === from ? c.total : c.total + 1 }
    if (c === from) return { ...c, issues: c.issues.filter(i => i.id !== id), total: Math.max(0, c.total - 1) }
    return c
  })
}

/** Swaps in the server's copy of a card wherever it sits. */
export function replaceCard(columns: BoardColumn[], card: IssueCard): BoardColumn[] {
  return columns.map(c => (c.issues.some(i => i.id === card.id) ? { ...c, issues: c.issues.map(i => (i.id === card.id ? { ...i, ...card } : i)) } : c))
}

export function appendCard(columns: BoardColumn[], statusId: string, card: IssueCard): BoardColumn[] {
  return columns.map(c => (c.status.id === statusId ? { ...c, issues: [...c.issues.filter(i => i.id !== card.id), card], total: c.total + 1 } : c))
}

/** Quick filter chips as stored in the board preferences: mine, recent, type:bug, priority:high, assignee:<id|none>. */
export interface QuickFilters {
  mine: boolean
  recent: boolean
  types: string[]
  priorities: string[]
  assignees: string[]
}

export function parseQuick(chips: string[]): QuickFilters {
  const of = (prefix: string) => chips.filter(c => c.startsWith(prefix)).map(c => c.slice(prefix.length))
  return { mine: chips.includes('mine'), recent: chips.includes('recent'), types: of('type:'), priorities: of('priority:'), assignees: of('assignee:') }
}

export const toggleChip = (chips: string[], chip: string) => (chips.includes(chip) ? chips.filter(c => c !== chip) : [...chips, chip])

/** Client-side filter over loaded cards: search on key or title, then the type, priority and person chips. */
export function cardMatches(card: IssueCard, q: string, f: QuickFilters): boolean {
  const needle = q.trim().toLowerCase()
  if (needle && !card.key.toLowerCase().includes(needle) && !card.title.toLowerCase().includes(needle)) return false
  if (f.types.length && !f.types.includes(card.type)) return false
  if (f.priorities.length && !f.priorities.includes(card.priority)) return false
  if (f.assignees.length && !f.assignees.includes(card.assignee?.id ?? 'none')) return false
  return true
}

export type LaneKind = 'all' | 'assignee' | 'epic' | 'priority'

export interface Lane {
  key: string
  kind: LaneKind
  person?: Person | null
  epic?: { id: string; key: string; title: string } | null
  priority?: Priority
}

export function laneKeyOf(card: IssueCard, swimlane: Swimlane, epicIds: Set<string>): string {
  if (swimlane === 'assignee') return `a:${card.assignee?.id ?? ''}`
  if (swimlane === 'epic') return `e:${card.parentId && epicIds.has(card.parentId) ? card.parentId : ''}`
  if (swimlane === 'priority') return `p:${card.priority}`
  return 'all'
}

/** Lanes that hold at least one card, in a stable order; the "nobody" / "no epic" lane goes last. */
export function buildLanes(cards: IssueCard[], swimlane: Swimlane, epics: { id: string; key: string; title: string }[]): Lane[] {
  if (swimlane === 'none') return [{ key: 'all', kind: 'all' }]
  const epicIds = new Set(epics.map(e => e.id))
  const used = new Set(cards.map(c => laneKeyOf(c, swimlane, epicIds)))
  if (swimlane === 'priority') return PRIORITIES.filter(p => used.has(`p:${p}`)).map(p => ({ key: `p:${p}`, kind: 'priority', priority: p }))
  if (swimlane === 'epic') {
    const lanes: Lane[] = epics.filter(e => used.has(`e:${e.id}`)).map(e => ({ key: `e:${e.id}`, kind: 'epic', epic: e }))
    return used.has('e:') ? [...lanes, { key: 'e:', kind: 'epic', epic: null }] : lanes
  }
  const people = new Map<string, Person>()
  for (const c of cards) if (c.assignee) people.set(c.assignee.id, c.assignee)
  const lanes: Lane[] = [...people.values()].sort((a, b) => a.name.localeCompare(b.name)).map(p => ({ key: `a:${p.id}`, kind: 'assignee', person: p }))
  return used.has('a:') ? [...lanes, { key: 'a:', kind: 'assignee', person: null }] : lanes
}

const DAY = 86_400_000

/** Whole days from today (local) to a YYYY-MM-DD date; negative when past. */
export function daysUntil(ymd: string, now = new Date()): number {
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number)
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / DAY)
}

/** Red when overdue, amber when due within two days; nothing for done issues. */
export function dueTone(due: string | null, done: boolean, now = new Date()): 'overdue' | 'soon' | null {
  if (!due || done) return null
  const days = daysUntil(due, now)
  return days < 0 ? 'overdue' : days <= 2 ? 'soon' : null
}

/** A column is full when one more issue would pass its WIP limit. */
export const columnFull = (c: BoardColumn) => c.status.wipLimit != null && c.status.wipLimit > 0 && c.total >= c.status.wipLimit
export const columnOver = (c: BoardColumn) => c.status.wipLimit != null && c.status.wipLimit > 0 && c.total > c.status.wipLimit

/** The project's workflow: a status with no transitions listed may move anywhere. */
export function transitionAllowed(project: Pick<TaskProject, 'transitions'>, from: string, to: string): boolean {
  if (from === to) return true
  const allowed = project.transitions?.[from]
  return !allowed || allowed.includes(to)
}
