import { TaskError, pgToTaskError } from './errors'
import { UUID_RE, iso, one, pool, rows, tx, type Db } from './sql'
import { PROJECT_KEY_RE, type StatusCategory, type TaskComponent, type TaskProject, type TaskStatus } from './types'

// Projects, their workflow (statuses + allowed transitions) and components.

const SELECT = `SELECT p.id, p.key, p.name, p.description, p.lead_id, p.default_assignee_id, p.is_default, p.archived_at FROM task_projects p`

export const toStatus = (r: any): TaskStatus => ({
  id: r.id,
  key: r.key ?? null,
  name: r.name ?? null,
  category: r.category,
  position: Number(r.position ?? 0),
  wipLimit: r.wip_limit == null ? null : Number(r.wip_limit),
  color: r.color ?? null,
})

const toComponent = (r: any): TaskComponent => ({ id: r.id, name: r.name, description: r.description ?? null, leadId: r.lead_id ?? null })

async function hydrate(db: Db, list: any[]): Promise<TaskProject[]> {
  if (!list.length) return []
  const ids = list.map(p => p.id)
  const [statuses, transitions, components] = await Promise.all([
    rows(db, `SELECT id, project_id, key, name, category, position, wip_limit, color FROM task_statuses WHERE project_id = ANY($1::uuid[]) ORDER BY position, created_at`, [ids]),
    rows(db, `SELECT project_id, from_status_id, to_status_id FROM task_transitions WHERE project_id = ANY($1::uuid[])`, [ids]),
    rows(db, `SELECT id, project_id, name, description, lead_id FROM task_components WHERE project_id = ANY($1::uuid[]) ORDER BY name`, [ids]),
  ])
  return list.map(p => {
    const map: Record<string, string[]> = {}
    for (const t of transitions) if (t.project_id === p.id) (map[t.from_status_id] ??= []).push(t.to_status_id)
    return {
      id: p.id,
      key: p.key,
      name: p.name ?? null,
      description: p.description ?? null,
      leadId: p.lead_id ?? null,
      defaultAssigneeId: p.default_assignee_id ?? null,
      isDefault: !!p.is_default,
      archivedAt: iso(p.archived_at),
      statuses: statuses.filter(s => s.project_id === p.id).map(toStatus),
      transitions: map,
      components: components.filter(c => c.project_id === p.id).map(toComponent),
    }
  })
}

/** The default project's id, made (OPS) the first time anything asks. */
export async function defaultProjectId(db: Db = pool): Promise<string> {
  return (await one<{ id: string }>(db, `SELECT task_default_project() AS id`))!.id
}

export async function listProjects(opts: { all?: boolean } = {}): Promise<TaskProject[]> {
  await defaultProjectId()
  const list = await rows(pool, `${SELECT} WHERE $1 OR p.archived_at IS NULL ORDER BY p.archived_at IS NOT NULL, p.is_default DESC, p.key`, [!!opts.all])
  return hydrate(pool, list)
}

/** A project by id or key; empty means the default project. */
export async function getProject(ref?: string | null, db: Db = pool): Promise<TaskProject> {
  const value = String(ref ?? '').trim()
  const id = value ? null : await defaultProjectId(db)
  const r = id
    ? await one(db, `${SELECT} WHERE p.id = $1`, [id])
    : UUID_RE.test(value)
      ? await one(db, `${SELECT} WHERE p.id = $1`, [value])
      : PROJECT_KEY_RE.test(value.toUpperCase())
        ? await one(db, `${SELECT} WHERE p.key = $1`, [value.toUpperCase()])
        : null
  if (!r) throw new TaskError(404, 'projectNotFound')
  return (await hydrate(db, [r]))[0]
}

async function requireAdmins(db: Db, ids: (string | null | undefined)[]): Promise<void> {
  const wanted = [...new Set(ids.filter((v): v is string => !!v))]
  if (!wanted.length) return
  const found = await rows(db, `SELECT id FROM admins WHERE id = ANY($1::uuid[]) AND is_active = true`, [wanted])
  if (found.length !== wanted.length) throw new TaskError(400, 'assigneeInvalid')
}

export interface ProjectInput {
  key: string
  name: string
  description?: string | null
  leadId?: string | null
  defaultAssigneeId?: string | null
}

export async function createProject(actorId: string, input: ProjectInput): Promise<TaskProject> {
  const key = input.key.trim().toUpperCase()
  if (!PROJECT_KEY_RE.test(key)) throw new TaskError(400, 'projectKeyInvalid')
  return tx(async db => {
    await requireAdmins(db, [input.leadId, input.defaultAssigneeId])
    const r = await one<{ id: string }>(
      db,
      `INSERT INTO task_projects (key, name, description, lead_id, default_assignee_id, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [key, input.name.trim(), input.description?.trim() || null, input.leadId ?? null, input.defaultAssigneeId ?? null, actorId]
    ).catch(err => pgToTaskError(err, 'projectKeyTaken', { key }))
    await db.query(`SELECT task_seed_statuses($1)`, [r!.id])
    return getProject(r!.id, db)
  })
}

export interface ProjectPatch {
  name?: string | null
  description?: string | null
  leadId?: string | null
  defaultAssigneeId?: string | null
  archived?: boolean
  isDefault?: true
}

export async function updateProject(id: string, patch: ProjectPatch): Promise<TaskProject> {
  return tx(async db => {
    const cur = await getProject(id, db)
    await requireAdmins(db, [patch.leadId, patch.defaultAssigneeId])
    const sets: string[] = []
    const params: unknown[] = [cur.id]
    const set = (col: string, v: unknown) => {
      params.push(v)
      sets.push(`${col} = $${params.length}`)
    }
    if (patch.name !== undefined) set('name', patch.name?.trim() || null)
    if (patch.description !== undefined) set('description', patch.description?.trim() || null)
    if (patch.leadId !== undefined) set('lead_id', patch.leadId)
    if (patch.defaultAssigneeId !== undefined) set('default_assignee_id', patch.defaultAssigneeId)
    if (patch.archived !== undefined) {
      if (patch.archived && cur.isDefault) throw new TaskError(400, 'projectDefaultArchive')
      sets.push(patch.archived ? 'archived_at = COALESCE(archived_at, now())' : 'archived_at = NULL')
    }
    if (patch.isDefault && !cur.isDefault) {
      if (cur.archivedAt && patch.archived !== false) throw new TaskError(400, 'projectArchived')
      await db.query(`UPDATE task_projects SET is_default = false WHERE is_default`)
      sets.push('is_default = true')
    }
    if (sets.length) await db.query(`UPDATE task_projects SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, params)
    return getProject(cur.id, db)
  })
}

// ── Workflow ──────────────────────────────────────────────────────────────────

export interface WorkflowStatusInput {
  /** An existing status id, or a temporary id the client made up for a new one. */
  id?: string
  tempId?: string
  key?: string | null
  name?: string | null
  category: StatusCategory
  wipLimit?: number | null
  color?: string | null
}

export interface WorkflowInput {
  statuses: WorkflowStatusInput[]
  /** from status id (or temp id) -> allowed target ids (or temp ids); a status left out may move anywhere. */
  transitions: Record<string, string[]>
  /** removed status id -> the status (id or temp id) its issues move to. */
  moveTo?: Record<string, string>
}

/** Saves the whole workflow in its given order. Issues in a removed status move to `moveTo[removed]`. */
export async function saveWorkflow(projectId: string, input: WorkflowInput): Promise<TaskProject> {
  if (!input.statuses.some(s => s.category === 'done') || !input.statuses.some(s => s.category !== 'done')) {
    throw new TaskError(400, 'workflowNeedsTodoDone')
  }
  return tx(async db => {
    const project = await getProject(projectId, db)
    const existing = new Map(project.statuses.map(s => [s.id, s]))
    const ids = new Map<string, string>()
    for (const [i, s] of input.statuses.entries()) {
      const name = s.name?.trim() || null
      const keep = s.id && existing.has(s.id) ? existing.get(s.id)! : null
      if (s.id && UUID_RE.test(s.id) && !keep) throw new TaskError(400, 'workflowStatusInvalid')
      if (keep) {
        if (!keep.key && !name) throw new TaskError(400, 'workflowStatusName')
        await db.query(`UPDATE task_statuses SET name = $2, category = $3, position = $4, wip_limit = $5, color = $6 WHERE id = $1`, [keep.id, name, s.category, i, s.wipLimit ?? null, s.color ?? null])
        ids.set(keep.id, keep.id)
        continue
      }
      if (!name) throw new TaskError(400, 'workflowStatusName')
      const r = await one<{ id: string }>(
        db,
        `INSERT INTO task_statuses (project_id, name, category, position, wip_limit, color) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [project.id, name, s.category, i, s.wipLimit ?? null, s.color ?? null]
      )
      const temp = s.tempId ?? s.id
      if (temp) ids.set(temp, r!.id)
    }
    const kept = new Set(ids.values())
    const removed = project.statuses.filter(s => !kept.has(s.id))
    for (const s of removed) {
      const target = input.moveTo?.[s.id] ? ids.get(input.moveTo[s.id]) : undefined
      const used = await one<{ n: number }>(db, `SELECT count(*)::int AS n FROM tasks WHERE status_id = $1`, [s.id])
      if (used!.n > 0) {
        if (!target) throw new TaskError(400, 'workflowMoveRequired')
        await db.query(`UPDATE tasks SET status_id = $2 WHERE status_id = $1`, [s.id, target])
      }
    }
    if (removed.length) await db.query(`DELETE FROM task_statuses WHERE id = ANY($1::uuid[])`, [removed.map(s => s.id)])
    await db.query(`DELETE FROM task_transitions WHERE project_id = $1`, [project.id])
    const pairs: [string, string][] = []
    for (const [from, targets] of Object.entries(input.transitions ?? {})) {
      const f = ids.get(from)
      if (!f) continue
      for (const to of targets) {
        const t = ids.get(to)
        if (t && t !== f) pairs.push([f, t])
      }
    }
    if (pairs.length) {
      await db.query(
        `INSERT INTO task_transitions (project_id, from_status_id, to_status_id)
         SELECT $1, f, t FROM unnest($2::uuid[], $3::uuid[]) AS x(f, t) ON CONFLICT DO NOTHING`,
        [project.id, pairs.map(p => p[0]), pairs.map(p => p[1])]
      )
    }
    return getProject(project.id, db)
  })
}

/** 409 (code transition) unless the workflow allows moving from one status to the other. */
export async function assertTransition(db: Db, fromId: string | null, toId: string): Promise<void> {
  if (!fromId || fromId === toId) return
  const r = await one<{ ruled: boolean; ok: boolean }>(
    db,
    `SELECT count(*) > 0 AS ruled, bool_or(to_status_id = $2) AS ok FROM task_transitions WHERE from_status_id = $1`,
    [fromId, toId]
  )
  if (r?.ruled && !r.ok) throw new TaskError(409, 'transitionNotAllowed', undefined, 'transition')
}

// ── Components ────────────────────────────────────────────────────────────────

export interface ComponentInput {
  name?: string
  description?: string | null
  leadId?: string | null
}

export async function createComponent(projectId: string, input: ComponentInput & { name: string }): Promise<TaskComponent> {
  const project = await getProject(projectId)
  await requireAdmins(pool, [input.leadId])
  const r = await one(pool, `INSERT INTO task_components (project_id, name, description, lead_id) VALUES ($1, $2, $3, $4) RETURNING id, name, description, lead_id`, [
    project.id,
    input.name.trim(),
    input.description?.trim() || null,
    input.leadId ?? null,
  ])
  return toComponent(r)
}

export async function updateComponent(id: string, patch: ComponentInput): Promise<TaskComponent> {
  await requireAdmins(pool, [patch.leadId])
  const r = await one(
    pool,
    `UPDATE task_components SET name = COALESCE($2, name), description = CASE WHEN $3 THEN $4 ELSE description END, lead_id = CASE WHEN $5 THEN $6::uuid ELSE lead_id END
      WHERE id = $1 RETURNING id, name, description, lead_id`,
    [id, patch.name?.trim() || null, patch.description !== undefined, patch.description?.trim() || null, patch.leadId !== undefined, patch.leadId ?? null]
  )
  if (!r) throw new TaskError(404, 'componentNotFound')
  return toComponent(r)
}

/** Deletes the component and takes it off every issue. */
export async function deleteComponent(id: string): Promise<void> {
  await tx(async db => {
    const r = await db.query(`DELETE FROM task_components WHERE id = $1`, [id])
    if (!r.rowCount) throw new TaskError(404, 'componentNotFound')
    await db.query(`UPDATE tasks SET component_ids = array_remove(component_ids, $1::uuid) WHERE $1::uuid = ANY(component_ids)`, [id])
  })
}
