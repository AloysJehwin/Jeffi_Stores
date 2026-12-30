import { kindLabel, resolveRecords } from '@/lib/team-hub/records'
import type { TeamViewer } from '@/lib/team-hub/types'
import type { AgentActor } from '@/lib/admin-agent/permissions'
import { listPeople } from '@/lib/tasks/lookup'
import { TaskError } from '@/lib/tasks/errors'
import { TASK_RECORD_KINDS, type Issue, type Person, type TaskProject } from '@/lib/tasks/types'

// Shared by the agent's task reads and proposals.

export const viewerOf = (actor?: AgentActor): TeamViewer => {
  if (!actor) throw new Error('No acting admin')
  return { id: actor.adminId, role: actor.role, scopes: actor.scopes }
}

export async function run<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof TaskError) throw new Error(`Task tracker refused: ${e.key}${e.values ? ` ${JSON.stringify(e.values)}` : ''}`)
    throw e
  }
}

export const str = (v: unknown) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim())
export const oneOf = <T extends string>(v: unknown, list: readonly T[], field: string): T | undefined => {
  const s = str(v).toLowerCase().replace(/[\s-]+/g, '_')
  if (!s) return undefined
  if (!(list as readonly string[]).includes(s)) throw new Error(`${field} must be one of: ${list.join(', ')}`)
  return s as T
}
export const dateOnly = (v: unknown, field: string): string | null | undefined => {
  if (v === null) return null
  const s = str(v)
  if (!s) return undefined
  if (!/^\d{4}-\d{2}-\d{2}/.test(s) || Number.isNaN(Date.parse(s.slice(0, 10)))) throw new Error(`${field} must be YYYY-MM-DD`)
  return s.slice(0, 10)
}

/** '1d 2h 30m', '90', '1.5h' -> minutes (8-hour days); null when unreadable. */
export function minutesOf(v: unknown): number | null {
  const s = str(v).toLowerCase()
  if (!s) return null
  if (/^\d+$/.test(s)) return parseInt(s, 10)
  let total = 0
  let hit = false
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*(d|h|m)/g)) {
    hit = true
    total += parseFloat(m[1]) * (m[2] === 'd' ? 480 : m[2] === 'h' ? 60 : 1)
  }
  return hit && total > 0 ? Math.round(total) : null
}

/** 'me', an admin id or a name (exact, then unique prefix) -> the admin. */
export async function resolvePerson(v: unknown, actor?: AgentActor, people?: Person[]): Promise<Person | null> {
  const s = str(v)
  if (!s || s === 'none' || s === 'unassigned') return null
  const all = people ?? (await listPeople())
  const me = s === 'me' || s === 'self' ? actor?.adminId : null
  const exact = all.find(p => p.id === (me ?? s)) ?? all.find(p => p.name.toLowerCase() === s.toLowerCase())
  if (exact) return exact
  const starts = all.filter(p => p.name.toLowerCase().startsWith(s.toLowerCase()))
  if (starts.length === 1) return starts[0]
  throw new Error(starts.length ? `"${s}" matches ${starts.map(p => p.name).join(', ')}: say which` : `No active admin called "${s}". Use list_task_people.`)
}

/** '@Asha Rao' in the text -> the tracker's mention token, so the person is notified. */
export function withMentions(body: string, people: Person[]): { body: string; mentions: string[] } {
  let out = body
  const ids: string[] = []
  for (const p of [...people].sort((a, b) => b.name.length - a.name.length)) {
    const re = new RegExp(`@${p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w\\]])`, 'gi')
    if (re.test(out)) {
      out = out.replace(re, `@[${p.name}](${p.id})`)
      ids.push(p.id)
    }
  }
  return { body: out, mentions: ids }
}

export const statusOf = (p: TaskProject, v: unknown) => {
  const s = str(v).toLowerCase()
  if (!s) throw new Error('status is required')
  const named = p.statuses.find(x => (x.name ?? '').toLowerCase() === s || x.key === s.replace(/[\s-]+/g, '_'))
  const byCategory = p.statuses.filter(x => x.category === s.replace(/[\s-]+/g, '_'))
  const st = named ?? (byCategory.length === 1 ? byCategory[0] : null)
  if (!st) throw new Error(`No status "${v}" in ${p.key}. Statuses: ${p.statuses.map(x => x.name ?? x.key).join(', ')}`)
  return st
}

export const statusLabel = (s: { key: string | null; name: string | null }) => s.name ?? (s.key ? s.key.replace(/_/g, ' ') : '')

export function brief(i: Issue) {
  return {
    key: i.key,
    title: i.title,
    type: i.type,
    priority: i.priority,
    status: i.statusCategory,
    assignee: i.assignee?.name ?? null,
    due: i.dueDate,
  }
}

export const RECORD_KIND_LIST = ['customer', ...TASK_RECORD_KINDS] as const

// Kinds whose title is a bare name; the others say what they are ("Order #1042").
const NAME_ONLY = new Set<string>(['customer', 'product', 'variant', 'purchase_order', 'supplier', 'review', 'brand', 'category'])

/** What a person calls the records; "this order" for one that is gone or that the admin may not read. */
export async function recordNames(actor: AgentActor | undefined, refs: { kind: (typeof RECORD_KIND_LIST)[number]; id: string }[]): Promise<string[]> {
  if (!refs.length) return []
  const cards = await resolveRecords(viewerOf(actor), refs)
  return cards.map(c => (c.access !== 'ok' || !c.title ? `this ${kindLabel(c.kind)}` : NAME_ONLY.has(c.kind) ? `${kindLabel(c.kind)} ${c.title}` : c.title))
}
