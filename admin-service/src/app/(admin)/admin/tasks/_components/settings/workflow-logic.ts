import type { StatusCategory, TaskProject } from '@/lib/tasks/types'

// The workflow editor's draft and the PUT body it becomes. Pure, so the rules are testable without a screen.

export interface DraftStatus {
  /** A saved status id, or a temporary id (new-1) for one added here. */
  id: string
  saved: boolean
  /** Built-in statuses have a key and may keep an empty name (shown translated). */
  key: string | null
  name: string
  category: StatusCategory
  /** The WIP field as typed; empty means no limit. */
  wip: string
  color: string | null
}

export interface WorkflowDraft {
  statuses: DraftStatus[]
  /** from id -> allowed target ids; a status missing here may move anywhere. */
  transitions: Record<string, string[]>
  /** removed saved status id -> the status its issues move to. */
  moveTo: Record<string, string>
}

export const STATUS_COLOURS = [
  { id: 'slate', value: '#64748b' },
  { id: 'blue', value: '#3b82f6' },
  { id: 'cyan', value: '#06b6d4' },
  { id: 'green', value: '#10b981' },
  { id: 'amber', value: '#f59e0b' },
  { id: 'orange', value: '#f97316' },
  { id: 'red', value: '#ef4444' },
  { id: 'pink', value: '#ec4899' },
  { id: 'violet', value: '#8b5cf6' },
] as const

export const MAX_STATUSES = 20

export function draftFrom(project: Pick<TaskProject, 'statuses' | 'transitions'>): WorkflowDraft {
  const statuses = [...project.statuses]
    .sort((a, b) => a.position - b.position)
    .map(s => ({ id: s.id, saved: true, key: s.key, name: s.name ?? '', category: s.category, wip: s.wipLimit == null ? '' : String(s.wipLimit), color: s.color }))
  const ids = new Set(statuses.map(s => s.id))
  const transitions: Record<string, string[]> = {}
  for (const [from, targets] of Object.entries(project.transitions ?? {})) {
    if (ids.has(from)) transitions[from] = targets.filter(t => ids.has(t) && t !== from)
  }
  return { statuses, transitions, moveTo: {} }
}

const nextTempId = (statuses: DraftStatus[]) => {
  const used = statuses.map(s => /^new-(\d+)$/.exec(s.id)?.[1]).filter(Boolean).map(Number)
  return `new-${Math.max(0, ...used) + 1}`
}

/** A new in-progress status, placed before the first done status. */
export function addStatus(draft: WorkflowDraft): { draft: WorkflowDraft; id: string } {
  const id = nextTempId(draft.statuses)
  const status: DraftStatus = { id, saved: false, key: null, name: '', category: 'in_progress', wip: '', color: null }
  const at = draft.statuses.findIndex(s => s.category === 'done')
  const statuses = [...draft.statuses]
  statuses.splice(at < 0 ? statuses.length : at, 0, status)
  return { draft: { ...draft, statuses }, id }
}

export function updateStatus(draft: WorkflowDraft, id: string, patch: Partial<Pick<DraftStatus, 'name' | 'category' | 'wip' | 'color'>>): WorkflowDraft {
  return { ...draft, statuses: draft.statuses.map(s => (s.id === id ? { ...s, ...patch } : s)) }
}

export function moveStatus(draft: WorkflowDraft, index: number, by: -1 | 1): WorkflowDraft {
  const to = index + by
  if (index < 0 || to < 0 || to >= draft.statuses.length) return draft
  const statuses = [...draft.statuses]
  ;[statuses[index], statuses[to]] = [statuses[to], statuses[index]]
  return { ...draft, statuses }
}

/** Takes a status out; a saved one's issues go to `target`. Rows and targets naming it go too. */
export function removeStatus(draft: WorkflowDraft, id: string, target?: string | null): WorkflowDraft {
  const gone = draft.statuses.find(s => s.id === id)
  if (!gone) return draft
  const statuses = draft.statuses.filter(s => s.id !== id)
  const transitions: Record<string, string[]> = {}
  for (const [from, targets] of Object.entries(draft.transitions)) if (from !== id) transitions[from] = targets.filter(t => t !== id)
  const moveTo: Record<string, string> = {}
  for (const [removed, to] of Object.entries(draft.moveTo)) {
    // Issues headed for this status follow its own issues.
    const next = to === id ? target : to
    if (next) moveTo[removed] = next
  }
  if (gone.saved && target) moveTo[id] = target
  return { statuses, transitions, moveTo }
}

/** Any: the status may move anywhere (no rows). Off: start from every other status, so nothing changes until one is unticked. */
export function setAny(draft: WorkflowDraft, from: string, any: boolean): WorkflowDraft {
  const transitions = { ...draft.transitions }
  if (any) delete transitions[from]
  else transitions[from] = draft.statuses.filter(s => s.id !== from).map(s => s.id)
  return { ...draft, transitions }
}

export function toggleTransition(draft: WorkflowDraft, from: string, to: string): WorkflowDraft {
  const list = draft.transitions[from]
  if (!list || from === to) return draft
  const next = list.includes(to) ? list.filter(t => t !== to) : draft.statuses.map(s => s.id).filter(id => id === to || list.includes(id))
  return { ...draft, transitions: { ...draft.transitions, [from]: next } }
}

/** Restricted rows with nothing ticked: saved as no rows, so the status may move anywhere. */
export const openRows = (draft: WorkflowDraft) => draft.statuses.filter(s => draft.transitions[s.id]?.length === 0)

export type WorkflowError = 'needsTodoDone' | 'nameRequired' | 'tooMany' | 'wip'

export function workflowErrors(draft: WorkflowDraft): WorkflowError[] {
  const out: WorkflowError[] = []
  const done = draft.statuses.filter(s => s.category === 'done').length
  if (!done || done === draft.statuses.length) out.push('needsTodoDone')
  if (draft.statuses.some(s => !s.key && !s.name.trim())) out.push('nameRequired')
  if (draft.statuses.length > MAX_STATUSES) out.push('tooMany')
  if (draft.statuses.some(s => !wipOk(s.wip))) out.push('wip')
  return out
}

/** Empty (no limit) or a whole number from 1 to 999. */
export function wipOk(wip: string): boolean {
  const v = wip.trim()
  return v === '' || (/^\d{1,3}$/.test(v) && Number(v) >= 1)
}

export interface WorkflowBody {
  statuses: { id?: string; tempId?: string; name: string | null; category: StatusCategory; wipLimit: number | null; color: string | null }[]
  transitions: Record<string, string[]>
  moveTo: Record<string, string>
}

/** PUT /projects/<id>/workflow: new statuses go by tempId, which transitions and moveTo may name. */
export function workflowBody(draft: WorkflowDraft): WorkflowBody {
  const ids = new Set(draft.statuses.map(s => s.id))
  const statuses = draft.statuses.map(s => {
    const fields = { name: s.name.trim() || null, category: s.category, wipLimit: s.wip.trim() ? Number(s.wip) : null, color: s.color }
    return s.saved ? { id: s.id, ...fields } : { tempId: s.id, ...fields }
  })
  const transitions: Record<string, string[]> = {}
  for (const s of draft.statuses) {
    const targets = (draft.transitions[s.id] ?? []).filter(t => t !== s.id && ids.has(t))
    if (targets.length) transitions[s.id] = targets
  }
  const moveTo: Record<string, string> = {}
  for (const [removed, to] of Object.entries(draft.moveTo)) if (ids.has(to)) moveTo[removed] = to
  return { statuses, transitions, moveTo }
}

export const sameDraft = (a: WorkflowDraft, b: WorkflowDraft) => JSON.stringify(workflowBody(a)) === JSON.stringify(workflowBody(b))

/** The status a removed one's issues go to by default: the nearest of the same category, else the first. */
export function defaultTarget(draft: WorkflowDraft, id: string): string | null {
  const gone = draft.statuses.find(s => s.id === id)
  const rest = draft.statuses.filter(s => s.id !== id)
  return (rest.find(s => s.category === gone?.category) ?? rest[0])?.id ?? null
}
