import { BULK_ACTIONS } from '@/lib/tasks/types'
import { callInternalApi, type AgentAction, type ActionResult } from './shared'

// Approved task actions: each one is the tracker's own API call with the approver's session, so the
// scope check, workflow rules, history and notifications are the same as a click in the tracker.

type Call = Awaited<ReturnType<typeof callInternalApi>>

const failed = (r: Call): ActionResult => ({
  result: null,
  error: (r.data && typeof r.data === 'object' && typeof r.data.error === 'string' && r.data.error) || `Request failed (${r.status})`,
})
const keyOk = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9-]{3,40}$/.test(v)
const issuePath = (ref: string) => `/api/admin/tasks/issues/${encodeURIComponent(ref)}`
const href = (key: string) => `/admin/tasks/${key}`

export async function createTask(action: AgentAction, cookie: string): Promise<ActionResult> {
  const p = action.payload ?? {}
  if (typeof p.title !== 'string' || !p.title.trim()) return { result: null, error: 'title required' }
  const r = await callInternalApi(cookie, 'POST', '/api/admin/tasks', p)
  if (!r.ok) return failed(r)
  const key = r.data?.issue?.key
  return { result: { summary: `Created ${key}: ${p.title}`, key, id: r.data?.issue?.id, href: href(key) }, error: null }
}

export async function updateTask(action: AgentAction, cookie: string): Promise<ActionResult> {
  const { ref, patch } = action.payload ?? {}
  if (!keyOk(ref) || !patch || typeof patch !== 'object') return { result: null, error: 'Invalid update' }
  const r = await callInternalApi(cookie, 'PATCH', issuePath(ref), patch)
  if (!r.ok) return failed(r)
  return { result: { summary: `Updated ${ref}`, key: ref, href: href(ref) }, error: null }
}

export async function moveTask(action: AgentAction, cookie: string): Promise<ActionResult> {
  const { ref, statusId, resolution } = action.payload ?? {}
  if (!keyOk(ref) || typeof statusId !== 'string') return { result: null, error: 'Invalid move' }
  // The admin approved this exact move: a full WIP column is a soft limit the board also lets them pass.
  const r = await callInternalApi(cookie, 'POST', `${issuePath(ref)}/move`, { statusId, force: true })
  if (!r.ok) return failed(r)
  if (typeof resolution === 'string' && resolution) {
    const res = await callInternalApi(cookie, 'PATCH', issuePath(ref), { resolution })
    if (!res.ok) return failed(res)
  }
  return { result: { summary: `Moved ${ref}`, key: ref, href: href(ref) }, error: null }
}

export async function commentTask(action: AgentAction, cookie: string): Promise<ActionResult> {
  const { ref, body, mentions } = action.payload ?? {}
  if (!keyOk(ref) || typeof body !== 'string' || !body.trim()) return { result: null, error: 'Invalid comment' }
  const r = await callInternalApi(cookie, 'POST', `${issuePath(ref)}/comments`, { body, mentions: Array.isArray(mentions) ? mentions : [] })
  if (!r.ok) return failed(r)
  return { result: { summary: `Commented on ${ref}`, key: ref, href: href(ref) }, error: null }
}

export async function linkTasks(action: AgentAction, cookie: string): Promise<ActionResult> {
  const { ref, toRef, kind } = action.payload ?? {}
  if (!keyOk(ref) || !keyOk(toRef) || typeof kind !== 'string') return { result: null, error: 'Invalid link' }
  const r = await callInternalApi(cookie, 'POST', `${issuePath(ref)}/links`, { kind, toRef })
  if (!r.ok) return failed(r)
  return { result: { summary: `${ref} ${kind} ${toRef}`, key: ref, href: href(ref) }, error: null }
}

export async function linkTaskRecord(action: AgentAction, cookie: string): Promise<ActionResult> {
  const { ref, kind, id } = action.payload ?? {}
  if (!keyOk(ref) || typeof kind !== 'string' || typeof id !== 'string') return { result: null, error: 'Invalid record link' }
  const r = kind === 'customer'
    ? await callInternalApi(cookie, 'PATCH', issuePath(ref), { customerId: id })
    : await callInternalApi(cookie, 'POST', `${issuePath(ref)}/records`, { kind, id })
  if (!r.ok) return failed(r)
  return { result: { summary: `Linked ${ref} to ${kind}`, key: ref, href: href(ref) }, error: null }
}

export async function logTaskWork(action: AgentAction, cookie: string): Promise<ActionResult> {
  const { ref, minutes, note, startedAt, remainingMinutes } = action.payload ?? {}
  if (!keyOk(ref) || typeof minutes !== 'number' || minutes <= 0) return { result: null, error: 'Invalid work log' }
  const r = await callInternalApi(cookie, 'POST', `${issuePath(ref)}/worklogs`, {
    minutes,
    note: note ?? null,
    ...(startedAt ? { startedAt } : {}),
    ...(remainingMinutes !== undefined ? { remainingMinutes } : {}),
  })
  if (!r.ok) return failed(r)
  return { result: { summary: `Logged ${minutes} min on ${ref}`, key: ref, href: href(ref) }, error: null }
}

export async function taskReminder(action: AgentAction, cookie: string): Promise<ActionResult> {
  const { ref, remindAt, note, watch } = action.payload ?? {}
  if (!keyOk(ref)) return { result: null, error: 'Invalid task' }
  const done: string[] = []
  if (typeof remindAt === 'string' && remindAt) {
    const r = await callInternalApi(cookie, 'POST', `${issuePath(ref)}/reminders`, { remindAt, note: note ?? null })
    if (!r.ok) return failed(r)
    done.push(`reminder at ${remindAt}`)
  }
  if (typeof watch === 'boolean') {
    const r = await callInternalApi(cookie, watch ? 'POST' : 'DELETE', `${issuePath(ref)}/watch`)
    if (!r.ok) return failed(r)
    done.push(watch ? 'watching' : 'not watching')
  }
  if (!done.length) return { result: null, error: 'Nothing to do' }
  return { result: { summary: `${ref}: ${done.join(', ')}`, key: ref, href: href(ref) }, error: null }
}

export async function sprintAction(action: AgentAction, cookie: string): Promise<ActionResult> {
  const { action: what, projectId, sprintId, body } = action.payload ?? {}
  const b = body && typeof body === 'object' ? body : {}
  let r: Call
  if (what === 'create' && typeof projectId === 'string') r = await callInternalApi(cookie, 'POST', `/api/admin/tasks/projects/${projectId}/sprints`, b)
  else if (typeof sprintId !== 'string') return { result: null, error: 'sprintId required' }
  else if (what === 'start') r = await callInternalApi(cookie, 'POST', `/api/admin/tasks/sprints/${sprintId}/start`, { startDate: b.startDate, endDate: b.endDate, goal: b.goal ?? null })
  else if (what === 'complete') r = await callInternalApi(cookie, 'POST', `/api/admin/tasks/sprints/${sprintId}/complete`, { moveTo: b.moveTo ?? 'backlog' })
  else if (what === 'update') r = await callInternalApi(cookie, 'PATCH', `/api/admin/tasks/sprints/${sprintId}`, { name: b.name, goal: b.goal, startDate: b.startDate, endDate: b.endDate })
  else return { result: null, error: 'Unsupported sprint action' }
  if (!r.ok) return failed(r)
  const name = r.data?.sprint?.name ?? 'sprint'
  const moved = typeof r.data?.moved === 'number' ? `, ${r.data.moved} unfinished moved` : ''
  return { result: { summary: `${what === 'create' ? 'Created' : what === 'start' ? 'Started' : what === 'complete' ? 'Completed' : 'Updated'} ${name}${moved}`, href: '/admin/tasks?view=backlog' }, error: null }
}

export async function bulkUpdateTasks(action: AgentAction, cookie: string): Promise<ActionResult> {
  const { ids, action: what, value } = action.payload ?? {}
  if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every(i => typeof i === 'string')) return { result: null, error: 'Invalid task list' }
  if (!(BULK_ACTIONS as readonly string[]).includes(what)) return { result: null, error: 'Unsupported bulk action' }
  const r = await callInternalApi(cookie, 'POST', '/api/admin/tasks/bulk', { ids, action: what, value: value ?? null })
  if (!r.ok) return failed(r)
  const n = Number(r.data?.updated ?? 0)
  return { result: { summary: `${what} applied to ${n} task${n === 1 ? '' : 's'}`, updated: n, href: '/admin/tasks?view=list' }, error: null }
}

export async function deleteTask(action: AgentAction, cookie: string): Promise<ActionResult> {
  const { ref } = action.payload ?? {}
  if (!keyOk(ref)) return { result: null, error: 'Invalid task' }
  const r = await callInternalApi(cookie, 'DELETE', issuePath(ref))
  if (!r.ok) return failed(r)
  return { result: { summary: `Deleted ${ref}` }, error: null }
}
