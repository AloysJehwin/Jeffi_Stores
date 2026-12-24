import type { ActivityEntry, IssueLink, LinkKind, Person, TaskProject, TaskStatus } from '@/lib/tasks/types'
import { zonedParts } from '@jeffi/i18n'
import { zonedTime } from '@/lib/social/recurring-schedule'
import { transitionAllowed } from '../board/board-logic'

// Pure helpers for the issue view: workflow targets, link groups, @mention tokens, local date-times. No React.

/** The project's statuses in board order, kept to the current one and those the workflow lets it move to. */
export function statusOptions(project: Pick<TaskProject, 'statuses' | 'transitions'>, fromId: string | null): TaskStatus[] {
  const sorted = [...project.statuses].sort((a, b) => a.position - b.position)
  return fromId ? sorted.filter(s => transitionAllowed(project, fromId, s.id)) : sorted
}

export type Direction = 'outward' | 'inward'

export interface Relation {
  kind: LinkKind
  direction: Direction
}

/** The ways one issue can point at another; relates reads the same both ways. */
export const RELATIONS: Relation[] = [
  { kind: 'blocks', direction: 'outward' },
  { kind: 'blocks', direction: 'inward' },
  { kind: 'relates', direction: 'outward' },
  { kind: 'duplicates', direction: 'outward' },
  { kind: 'duplicates', direction: 'inward' },
  { kind: 'clones', direction: 'outward' },
  { kind: 'clones', direction: 'inward' },
]

export const relationId = (r: Relation) => `${r.kind}.${r.kind === 'relates' ? 'outward' : r.direction}`

export function parseRelation(id: string): Relation | null {
  return RELATIONS.find(r => relationId(r) === id) ?? null
}

/** Links grouped by relation, in RELATIONS order, empty groups left out. */
export function groupLinks(links: IssueLink[]): { relation: Relation; links: IssueLink[] }[] {
  return RELATIONS.map(relation => ({ relation, links: links.filter(l => relationId(l) === relationId(relation)) })).filter(g => g.links.length > 0)
}

const TOKEN = /@\[([^\]]{1,120})\]\(([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\)/gi

export type Segment = { text: string } | { mention: string; id: string }

/** A comment body as text runs and `@[Name](id)` mentions. */
export function mentionSegments(body: string): Segment[] {
  const out: Segment[] = []
  let at = 0
  for (const m of body.matchAll(TOKEN)) {
    if (m.index! > at) out.push({ text: body.slice(at, m.index) })
    out.push({ mention: m[1], id: m[2].toLowerCase() })
    at = m.index! + m[0].length
  }
  if (at < body.length) out.push({ text: body.slice(at) })
  return out
}

/** Admin ids mentioned in a body, once each, in order. */
export const mentionIds = (body: string) => [...new Set([...body.matchAll(TOKEN)].map(m => m[2].toLowerCase()))]

/** The name being typed after an @ that starts a word, up to the caret; null when the caret is not in one. */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret)
  const at = before.lastIndexOf('@')
  if (at < 0 || (at > 0 && !/\s/.test(before[at - 1]))) return null
  const query = before.slice(at + 1)
  if (query.length > 40 || /[\n[\]()@]/.test(query)) return null
  return { start: at, query }
}

/** Replaces the typed `@que` with the person's token and a space; returns the new text and caret. */
export function insertMention(text: string, start: number, caret: number, person: Person): { text: string; caret: number } {
  const token = `@[${person.name.replace(/[[\]]/g, '')}](${person.id}) `
  return { text: text.slice(0, start) + token + text.slice(caret), caret: start + token.length }
}

export const matchesPerson = (p: Person, query: string) => p.name.toLowerCase().includes(query.trim().toLowerCase())

const pad = (n: number) => String(n).padStart(2, '0')

/** An instant as the DateTimePicker's local 'YYYY-MM-DDTHH:MM'. */
export function toLocalInput(value: string | Date): string {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** The DateTimePicker's local value as an ISO instant; null when empty or unreadable. */
export function fromLocalInput(value: string): string | null {
  if (!value) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** An instant as the DateTimePicker's 'YYYY-MM-DDTHH:MM' on the clock of `tz` (a store's outside India). */
export function toZonedInput(value: string | Date, tz: string): string {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  const p = zonedParts(tz, d)
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`
}

/** The DateTimePicker's value read on the clock of `tz`, as an ISO instant; null when empty or unreadable. */
export function fromZonedInput(value: string, tz: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(value)
  if (!m) return null
  const d = zonedTime(m[1], m[2], tz)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** Bytes as KB or MB with one decimal. */
export function fileSize(bytes: number | null | undefined): string {
  if (bytes == null) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(/\.0$/, '')} KB`
  return `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, '')} MB`
}

/** Spent against the larger of the estimate and spent plus remaining, as a 0..100 bar. */
export function timeProgress(spent: number, estimate: number | null, remaining: number | null): number {
  const whole = Math.max(estimate ?? 0, spent + (remaining ?? 0))
  return whole > 0 ? Math.min(100, Math.round((spent / whole) * 100)) : 0
}

export type HistoryValue =
  | { kind: 'none' }
  | { kind: 'text'; text: string }
  | { kind: 'status'; key: string | null; name: string | null }
  | { kind: 'enum'; ns: 'priority' | 'type' | 'resolution'; value: string }
  | { kind: 'day'; value: string }
  | { kind: 'instant'; value: string }
  | { kind: 'minutes'; value: number }
  | { kind: 'list'; items: string[] }
  | { kind: 'components'; ids: string[] }

export type HistoryLine =
  | { kind: 'event'; key: 'created' | 'commentAdded' | 'commentRemoved' | 'recordAdded' | 'recordRemoved' | 'watching' | 'unwatching' | 'worklogRemoved' }
  | { kind: 'event'; key: 'attached' | 'attachmentRemoved'; name: string }
  | { kind: 'event'; key: 'linked' | 'unlinked'; issueKey: string }
  | { kind: 'event'; key: 'logged'; minutes: number }
  | { kind: 'change'; field: string; from: HistoryValue; to: HistoryValue }

/** Fields with their own label in issue.history.field.*; others read as "a field". */
export const HISTORY_FIELDS = ['title', 'description', 'type', 'priority', 'status', 'resolution', 'assignee', 'parent', 'sprint', 'customer', 'labels', 'components', 'dueDate', 'dueAt', 'startDate', 'estimateMinutes', 'remainingMinutes', 'storyPoints', 'project'] as const

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
const NONE: HistoryValue = { kind: 'none' }

function fieldValue(field: string, raw: string | null, name: unknown): HistoryValue {
  if (['assignee', 'parent', 'sprint', 'customer'].includes(field)) return str(name) ? { kind: 'text', text: String(name) } : NONE
  if (raw == null || raw === '') return NONE
  switch (field) {
    case 'priority':
    case 'type':
    case 'resolution':
      return { kind: 'enum', ns: field, value: raw }
    case 'dueDate':
    case 'startDate':
      return { kind: 'day', value: raw.slice(0, 10) }
    case 'dueAt':
      return { kind: 'instant', value: raw }
    case 'estimateMinutes':
    case 'remainingMinutes':
      return Number.isFinite(Number(raw)) ? { kind: 'minutes', value: Number(raw) } : NONE
    case 'labels':
      return { kind: 'list', items: raw.split(',').filter(Boolean) }
    case 'components':
      return { kind: 'components', ids: raw.split(',').filter(Boolean) }
    case 'description':
    case 'project':
      return NONE
    default:
      return { kind: 'text', text: raw }
  }
}

/** One history row as a readable change: an event, or a field going from one value to another. */
export function historyLine(e: Pick<ActivityEntry, 'kind' | 'field' | 'oldValue' | 'newValue' | 'meta'>): HistoryLine {
  const meta = e.meta ?? {}
  const removed = meta.action === 'remove'
  switch (e.kind) {
    case 'created':
      return { kind: 'event', key: 'created' }
    case 'comment':
      return { kind: 'event', key: removed ? 'commentRemoved' : 'commentAdded' }
    case 'attachment':
      return { kind: 'event', key: removed ? 'attachmentRemoved' : 'attached', name: str(removed ? e.oldValue : e.newValue) ?? '' }
    case 'link':
      return { kind: 'event', key: removed ? 'unlinked' : 'linked', issueKey: str(meta.key) ?? '' }
    case 'worklog': {
      const minutes = Number(e.newValue)
      return removed || !Number.isFinite(minutes) || minutes <= 0 ? { kind: 'event', key: 'worklogRemoved' } : { kind: 'event', key: 'logged', minutes }
    }
    case 'record':
      return { kind: 'event', key: removed ? 'recordRemoved' : 'recordAdded' }
    case 'watcher':
      return { kind: 'event', key: removed ? 'unwatching' : 'watching' }
  }
  const field = e.field ?? ''
  if (field === 'status') {
    const side = (k: unknown, n: unknown): HistoryValue => (str(k) || str(n) ? { kind: 'status', key: str(k), name: str(n) } : NONE)
    return { kind: 'change', field, from: side(meta.fromKey, meta.fromName), to: side(meta.toKey, meta.toName) }
  }
  return { kind: 'change', field, from: fieldValue(field, e.oldValue, meta.fromName), to: fieldValue(field, e.newValue, meta.toName) }
}
