import { DASHBOARD_GADGETS, STATUS_CATEGORIES, type ActivityEntry, type DashboardConfig, type DashboardGadget, type IssueCard, type StatusCategory, type TaskStatus } from '@/lib/tasks/types'

// Pure helpers behind the dashboard: which gadgets show, the period, status groups and activity sentences.

export const PERIODS = [7, 30, 90] as const
export type Period = (typeof PERIODS)[number]

export const isGadget = (v: unknown): v is DashboardGadget => typeof v === 'string' && (DASHBOARD_GADGETS as readonly string[]).includes(v)

export const periodOf = (v: unknown): Period => {
  const n = Number(v)
  return (PERIODS as readonly number[]).includes(n) ? (n as Period) : 30
}

/** The gadgets to show, in order: the saved list (unknown and repeated ids dropped), else all of them. */
export function visibleGadgets(config: DashboardConfig | null | undefined): DashboardGadget[] {
  if (!Array.isArray(config?.gadgets)) return [...DASHBOARD_GADGETS]
  return [...new Set(config.gadgets.filter(isGadget))]
}

export interface GadgetRow {
  id: DashboardGadget
  on: boolean
}

/** Every gadget for the settings dialog: the shown ones in their order, then the hidden ones. */
export function gadgetRows(shown: DashboardGadget[]): GadgetRow[] {
  return [...shown.map(id => ({ id, on: true })), ...DASHBOARD_GADGETS.filter(g => !shown.includes(g)).map(id => ({ id, on: false }))]
}

export function moveRow<T>(list: T[], from: number, by: -1 | 1): T[] {
  const to = from + by
  if (from < 0 || to < 0 || to >= list.length) return list
  const next = [...list]
  ;[next[from], next[to]] = [next[to], next[from]]
  return next
}

export function dashboardUrl(projectId: string | null, days: number): string {
  const p = new URLSearchParams()
  if (projectId) p.set('project', projectId)
  p.set('days', String(days))
  return `/api/admin/tasks/dashboard?${p}`
}

export interface StatusGroup {
  label: string
  category: StatusCategory
  issues: IssueCard[]
}

const CATEGORY_RANK: Record<StatusCategory, number> = { todo: 0, in_progress: 1, done: 2 }

/** Issues grouped by status name (statuses of the same name merge across projects), in workflow order. */
export function groupByStatus(cards: IssueCard[], statusOf: (id: string | null) => TaskStatus | undefined, nameOf: (s: TaskStatus | undefined, category: StatusCategory) => string): StatusGroup[] {
  const groups = new Map<string, StatusGroup & { position: number }>()
  for (const card of cards) {
    const status = statusOf(card.statusId)
    const label = nameOf(status, card.statusCategory)
    const group = groups.get(label) ?? { label, category: status?.category ?? card.statusCategory, issues: [], position: status?.position ?? 0 }
    group.issues.push(card)
    groups.set(label, group)
  }
  return [...groups.values()]
    .sort((a, b) => CATEGORY_RANK[a.category] - CATEGORY_RANK[b.category] || a.position - b.position || a.label.localeCompare(b.label))
    .map(({ label, category, issues }) => ({ label, category, issues }))
}

export const sumOf = (list: number[]) => list.reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0)

export const isCategory = (v: unknown): v is StatusCategory => typeof v === 'string' && (STATUS_CATEGORIES as readonly string[]).includes(v)

/** Field names the history writes that have their own word; anything else reads as "details". */
export const ACTIVITY_FIELDS = [
  'title', 'description', 'type', 'status', 'priority', 'assignee', 'sprint', 'startDate', 'dueDate', 'dueAt', 'estimateMinutes',
  'remainingMinutes', 'storyPoints', 'resolution', 'customer', 'parent', 'labels', 'components', 'project',
] as const

export type ActivityLine =
  | { key: 'created' | 'commentAdded' | 'commentRemoved' | 'unlinked' | 'worklogRemoved' | 'recordAdded' | 'recordRemoved' | 'watching' | 'unwatching' | 'unassigned' | 'sprintRemoved' }
  | { key: 'status'; from: { key: string | null; name: string | null }; to: { key: string | null; name: string | null } }
  | { key: 'assigned'; name: string }
  | { key: 'priority'; priority: string }
  | { key: 'sprint'; name: string }
  | { key: 'field'; field: string }
  | { key: 'attached' | 'attachmentRemoved'; name: string }
  | { key: 'linked'; issueKey: string }
  | { key: 'logged'; minutes: number }

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)
const PRIORITY_VALUES = ['urgent', 'high', 'medium', 'low']

/** What one history row says happened, before translation. */
export function activityLine(e: Pick<ActivityEntry, 'kind' | 'field' | 'oldValue' | 'newValue' | 'meta'>): ActivityLine {
  const meta = e.meta ?? {}
  const removed = meta.action === 'remove'
  switch (e.kind) {
    case 'created':
      return { key: 'created' }
    case 'comment':
      return { key: removed ? 'commentRemoved' : 'commentAdded' }
    case 'attachment':
      return { key: removed ? 'attachmentRemoved' : 'attached', name: text(removed ? e.oldValue : e.newValue) ?? '' }
    case 'link':
      return removed || !text(meta.key) ? { key: 'unlinked' } : { key: 'linked', issueKey: String(meta.key) }
    case 'worklog': {
      const minutes = Number(e.newValue)
      return removed || !Number.isFinite(minutes) || minutes <= 0 ? { key: 'worklogRemoved' } : { key: 'logged', minutes }
    }
    case 'record':
      return { key: removed ? 'recordRemoved' : 'recordAdded' }
    case 'watcher':
      return { key: removed ? 'unwatching' : 'watching' }
  }
  const field = e.field ?? ''
  if (field === 'status' && (meta.toKey || meta.toName)) {
    return { key: 'status', from: { key: text(meta.fromKey), name: text(meta.fromName) }, to: { key: text(meta.toKey), name: text(meta.toName) } }
  }
  if (field === 'assignee' && !meta.bulk) {
    if (text(meta.toName)) return { key: 'assigned', name: String(meta.toName) }
    if (!e.newValue) return { key: 'unassigned' }
  }
  if (field === 'priority' && e.newValue && PRIORITY_VALUES.includes(e.newValue)) return { key: 'priority', priority: e.newValue }
  if (field === 'sprint' && !meta.bulk) {
    if (text(meta.toName)) return { key: 'sprint', name: String(meta.toName) }
    if (!e.newValue) return { key: 'sprintRemoved' }
  }
  return { key: 'field', field: (ACTIVITY_FIELDS as readonly string[]).includes(field) ? field : 'other' }
}
