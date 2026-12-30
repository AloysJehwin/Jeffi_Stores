import { getTranslator } from '@jeffi/i18n/load'
import { recipientLocale } from '@/lib/email/recipient'
import { logActivity } from './activity'
import { TaskError } from './errors'
import { getProject } from './projects'
import { iso, one, pool, rows, tx, type Db } from './sql'
import type { Sprint } from './types'

// Sprints: planned -> active (one per project) -> closed. Completing one keeps its done issues and moves the rest on.

const COLS = `id, project_id, name, goal, state, to_char(start_date, 'YYYY-MM-DD') AS start_day, to_char(end_date, 'YYYY-MM-DD') AS end_day, started_at, completed_at`

export const toSprint = (r: any): Sprint => ({
  id: r.id,
  projectId: r.project_id,
  name: r.name,
  goal: r.goal ?? null,
  state: r.state,
  startDate: r.start_day ?? null,
  endDate: r.end_day ?? null,
  startedAt: iso(r.started_at),
  completedAt: iso(r.completed_at),
})

/** Active first, then planned in creation order, then closed newest first. */
export async function listSprints(projectRef: string, opts: { states?: string[] } = {}, db: Db = pool): Promise<Sprint[]> {
  const project = await getProject(projectRef, db)
  const list = await rows(
    db,
    `SELECT ${COLS} FROM task_sprints WHERE project_id = $1 AND ($2::text[] IS NULL OR state = ANY($2::text[]))
      ORDER BY CASE state WHEN 'active' THEN 0 WHEN 'planned' THEN 1 ELSE 2 END, CASE WHEN state = 'closed' THEN completed_at END DESC NULLS LAST, created_at`,
    [project.id, opts.states ?? null]
  )
  return list.map(toSprint)
}

export async function activeSprint(projectId: string, db: Db = pool): Promise<Sprint | null> {
  const r = await one(db, `SELECT ${COLS} FROM task_sprints WHERE project_id = $1 AND state = 'active'`, [projectId])
  return r ? toSprint(r) : null
}

export async function getSprint(id: string, db: Db = pool, lock = false): Promise<Sprint> {
  const r = await one(db, `SELECT ${COLS} FROM task_sprints WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id])
  if (!r) throw new TaskError(404, 'sprintNotFound')
  return toSprint(r)
}

/** "OPS Sprint 3" in the actor's language, numbered after the project's sprints so far. */
async function defaultName(db: Db, actorId: string, projectId: string, key: string): Promise<string> {
  const n = (await one<{ n: number }>(db, `SELECT count(*)::int + 1 AS n FROM task_sprints WHERE project_id = $1`, [projectId]))!.n
  try {
    const pref = await one<{ preferred_locale: string | null }>(db, `SELECT preferred_locale FROM admins WHERE id = $1`, [actorId])
    const lang = await recipientLocale({ kind: 'staff', preferred: pref?.preferred_locale ?? null })
    return (await getTranslator(lang.locale, 'admin.tasks'))('defaults.sprintName', { key, n })
  } catch {
    return `${key} Sprint ${n}`
  }
}

/** "Sprint 3" -> "Sprint 4"; a name without a trailing number gets " 2". */
export function nextSprintName(name: string): string {
  const m = /^(.*?)(\d+)\s*$/.exec(name)
  return m ? `${m[1]}${Number(m[2]) + 1}` : `${name.trim()} 2`
}

export interface SprintInput {
  name?: string
  goal?: string | null
  startDate?: string | null
  endDate?: string | null
}

export async function createSprint(actorId: string, projectRef: string, input: SprintInput): Promise<Sprint> {
  return tx(async db => {
    const project = await getProject(projectRef, db)
    if (project.archivedAt) throw new TaskError(400, 'projectArchived')
    const name = input.name?.trim() || (await defaultName(db, actorId, project.id, project.key))
    const r = await one(
      db,
      `INSERT INTO task_sprints (project_id, name, goal, start_date, end_date, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLS}`,
      [project.id, name.slice(0, 120), input.goal?.trim() || null, input.startDate ?? null, input.endDate ?? null, actorId]
    )
    return toSprint(r)
  })
}

export async function updateSprint(id: string, patch: SprintInput): Promise<Sprint> {
  const cur = await getSprint(id)
  if (cur.state === 'closed' && (patch.startDate !== undefined || patch.endDate !== undefined)) throw new TaskError(400, 'sprintClosed')
  const r = await one(
    pool,
    `UPDATE task_sprints SET name = COALESCE($2, name), goal = CASE WHEN $3 THEN $4 ELSE goal END,
            start_date = CASE WHEN $5 THEN $6::date ELSE start_date END, end_date = CASE WHEN $7 THEN $8::date ELSE end_date END
      WHERE id = $1 RETURNING ${COLS}`,
    [id, patch.name?.trim().slice(0, 120) || null, patch.goal !== undefined, patch.goal?.trim() || null, patch.startDate !== undefined, patch.startDate ?? null, patch.endDate !== undefined, patch.endDate ?? null]
  )
  return toSprint(r)
}

/** A planned or active sprint; its issues go back to the backlog. */
export async function deleteSprint(id: string): Promise<void> {
  const cur = await getSprint(id)
  if (cur.state === 'closed') throw new TaskError(400, 'sprintClosed')
  await pool.query(`DELETE FROM task_sprints WHERE id = $1`, [id])
}

export async function startSprint(id: string, input: { startDate: string; endDate: string; goal?: string | null }): Promise<Sprint> {
  return tx(async db => {
    const cur = await getSprint(id, db, true)
    if (cur.state !== 'planned') throw new TaskError(400, 'sprintNotPlanned')
    if (await activeSprint(cur.projectId, db)) throw new TaskError(409, 'sprintActiveExists')
    const r = await one(
      db,
      `UPDATE task_sprints SET state = 'active', started_at = now(), start_date = $2, end_date = $3, goal = COALESCE($4, goal) WHERE id = $1 RETURNING ${COLS}`,
      [id, input.startDate, input.endDate, input.goal?.trim() || null]
    ).catch(err => {
      if ((err as { code?: string })?.code === '23505') throw new TaskError(409, 'sprintActiveExists')
      throw err
    })
    return toSprint(r)
  })
}

/**
 * Closes the active sprint. Done issues stay in it; the rest move, in rank order, to the backlog, a planned sprint of
 * the project, or a new sprint named after this one.
 */
export async function completeSprint(actorId: string, id: string, moveTo: string): Promise<{ sprint: Sprint; moved: number }> {
  return tx(async db => {
    const cur = await getSprint(id, db, true)
    if (cur.state !== 'active') throw new TaskError(400, 'sprintNotActive')
    let target: Sprint | null = null
    if (moveTo === 'new') {
      const r = await one(db, `INSERT INTO task_sprints (project_id, name, created_by) VALUES ($1, $2, $3) RETURNING ${COLS}`, [cur.projectId, nextSprintName(cur.name).slice(0, 120), actorId])
      target = toSprint(r)
    } else if (moveTo !== 'backlog') {
      target = await getSprint(moveTo, db).catch(() => null)
      if (!target || target.projectId !== cur.projectId || target.state !== 'planned') throw new TaskError(400, 'sprintTargetInvalid')
    }
    const moved = await rows<{ id: string }>(
      db,
      `UPDATE tasks SET sprint_id = $2 WHERE sprint_id = $1 AND status IN ('pending', 'in_progress') RETURNING id`,
      [id, target?.id ?? null]
    )
    await logActivity(
      db,
      moved.map(m => ({ taskId: m.id, actorId, kind: 'field' as const, field: 'sprint', oldValue: id, newValue: target?.id ?? null, meta: { fromName: cur.name, toName: target?.name ?? null } }))
    )
    const r = await one(db, `UPDATE task_sprints SET state = 'closed', completed_at = now() WHERE id = $1 RETURNING ${COLS}`, [id])
    return { sprint: toSprint(r), moved: moved.length }
  })
}
