import { requireReadable, resolveRecords } from '@/lib/team-hub/records'
import { TeamHubError, type RecordKind, type TeamViewer } from '@/lib/team-hub/types'
import { logActivity } from './activity'
import { TaskError } from './errors'
import { OPEN, cardsSql, findIssue, pool, rows, toCard, type Db } from './sql'
import { TASK_RECORD_KINDS, type IssueCard, type TaskRecordKind, type TaskRecordRef } from './types'

// Store records an issue is about (task_records). The customer is the issue's own user_id, kind 'customer' here.
// Labels and links come from the Team hub's record sources, per viewer: a kind they can't read shows no label.

export const RECORD_REF_KINDS = [...TASK_RECORD_KINDS, 'customer'] as const
export type RecordRefKind = (typeof RECORD_REF_KINDS)[number]

export async function listRecords(taskId: string, viewer: TeamViewer, db: Db = pool): Promise<TaskRecordRef[]> {
  const refs = await rows<{ kind: TaskRecordKind; record_id: string }>(db, `SELECT kind, record_id FROM task_records WHERE task_id = $1 ORDER BY created_at`, [taskId])
  if (!refs.length) return []
  const cards = await resolveRecords(viewer, refs.map(r => ({ kind: r.kind as RecordKind, id: r.record_id })))
  return cards.map(c => ({
    kind: c.kind as TaskRecordKind,
    id: c.id,
    label: c.access === 'ok' ? (c.title ?? null) : null,
    href: c.access === 'ok' ? (c.href ?? null) : null,
  }))
}

/** Throws unless the viewer may read each record and it exists. */
export async function checkRecords(viewer: TeamViewer, refs: { kind: RecordRefKind; id: string }[]): Promise<void> {
  if (!refs.length) return
  try {
    await requireReadable(viewer, refs.map(r => ({ kind: r.kind as RecordKind, id: r.id })))
  } catch (err) {
    if (err instanceof TeamHubError) throw new TaskError(err.status === 404 ? 404 : err.status === 403 ? 403 : 400, err.status === 404 ? 'recordMissing' : err.status === 403 ? 'recordForbidden' : 'recordInvalid')
    throw err
  }
}

/** Links records inside an open transaction (checked first by the caller). A customer sets the issue's customer. */
export async function insertRecords(db: Db, taskId: string, actorId: string, refs: { kind: RecordRefKind; id: string }[]): Promise<void> {
  for (const r of refs) {
    if (r.kind === 'customer') {
      await db.query(`UPDATE tasks SET user_id = $2 WHERE id = $1`, [taskId, r.id])
      continue
    }
    await db.query(`INSERT INTO task_records (task_id, kind, record_id, created_by) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [taskId, r.kind, r.id, actorId])
  }
}

export async function addRecord(actorId: string, viewer: TeamViewer, ref: string, rec: { kind: RecordRefKind; id: string }): Promise<void> {
  const issue = await findIssue(ref)
  await checkRecords(viewer, [rec])
  if (rec.kind === 'customer') {
    const old = (await rows<{ user_id: string | null }>(pool, `SELECT user_id FROM tasks WHERE id = $1`, [issue.id]))[0]?.user_id ?? null
    if (old === rec.id) return
    await insertRecords(pool, issue.id, actorId, [rec])
    await logActivity(pool, [{ taskId: issue.id, actorId, kind: 'field', field: 'customer', oldValue: old, newValue: rec.id }])
    return
  }
  const r = await pool.query(`INSERT INTO task_records (task_id, kind, record_id, created_by) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [issue.id, rec.kind, rec.id, actorId])
  if (r.rowCount) await logActivity(pool, [{ taskId: issue.id, actorId, kind: 'record', newValue: rec.id, meta: { action: 'add', kind: rec.kind } }])
}

export async function removeRecord(actorId: string, ref: string, rec: { kind: RecordRefKind; id: string }): Promise<void> {
  const issue = await findIssue(ref)
  if (rec.kind === 'customer') {
    const r = await pool.query(`UPDATE tasks SET user_id = NULL WHERE id = $1 AND user_id = $2`, [issue.id, rec.id])
    if (r.rowCount) await logActivity(pool, [{ taskId: issue.id, actorId, kind: 'field', field: 'customer', oldValue: rec.id, newValue: null }])
    return
  }
  const r = await pool.query(`DELETE FROM task_records WHERE task_id = $1 AND kind = $2 AND record_id = $3`, [issue.id, rec.kind, rec.id])
  if (r.rowCount) await logActivity(pool, [{ taskId: issue.id, actorId, kind: 'record', oldValue: rec.id, meta: { action: 'remove', kind: rec.kind } }])
}

/** Issues linked to one store record, open first; a customer's are the issues about them. */
export async function issuesForRecord(kind: RecordRefKind, id: string): Promise<IssueCard[]> {
  const where = kind === 'customer' ? 't.user_id = $1' : 'EXISTS (SELECT 1 FROM task_records r WHERE r.task_id = t.id AND r.kind = $2 AND r.record_id = $1)'
  return (await rows(pool, cardsSql(where, `${OPEN} DESC, t.updated_at DESC`, 100), kind === 'customer' ? [id] : [id, kind])).map(toCard)
}
