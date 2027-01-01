import { outreachPool } from '../db'
import { recordEvent } from '../events'
import { deleteRuns } from './run-rows'
import { getWorkflowRow, WorkflowError } from './store'
import type { WorkflowActor, WorkflowGlobalSettings } from './types'

const DEFAULTS: WorkflowGlobalSettings = { retentionDays: 30, alertOnFailure: false, errorWorkflowId: null, lastCleanupAt: null, lastCleanup: null, updatedBy: null, updatedAt: null }
const BATCH = 2000
const MAX_BATCHES = 10
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)

export async function getGlobalSettings(): Promise<WorkflowGlobalSettings> {
  const r = await outreachPool().query(`SELECT * FROM workflow_settings WHERE id = 'global'`)
  const row = r.rows[0]
  if (!row) return { ...DEFAULTS }
  return {
    retentionDays: row.retention_days,
    alertOnFailure: row.alert_on_failure,
    errorWorkflowId: row.error_workflow_id ?? null,
    lastCleanupAt: iso(row.last_cleanup_at),
    lastCleanup: row.last_cleanup ?? null,
    updatedBy: row.updated_by ?? null,
    updatedAt: iso(row.updated_at),
  }
}

export async function updateGlobalSettings(patch: { retentionDays?: number; alertOnFailure?: boolean; errorWorkflowId?: string | null }, actor: WorkflowActor): Promise<WorkflowGlobalSettings> {
  const { retentionDays, alertOnFailure, errorWorkflowId } = patch
  if (retentionDays !== undefined && (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650)) throw new WorkflowError('Retention must be a whole number of days from 1 to 3650', 400)
  if (alertOnFailure !== undefined && typeof alertOnFailure !== 'boolean') throw new WorkflowError('alertOnFailure must be true or false', 400)
  if (errorWorkflowId) {
    const target = await getWorkflowRow(errorWorkflowId)
    if (!target) throw new WorkflowError('That error workflow does not exist', 400)
    if (target.draft_graph?.nodes?.some(n => n.type.startsWith('trigger.') && n.type !== 'trigger.error')) throw new WorkflowError('The error workflow must start with "On workflow error"', 400)
  }
  const cols = ['id', 'updated_by']
  const vals: unknown[] = ['global', actor.label]
  const sets = ['updated_by = EXCLUDED.updated_by', 'updated_at = now()']
  if (retentionDays !== undefined) {
    cols.push('retention_days')
    vals.push(retentionDays)
    sets.push('retention_days = EXCLUDED.retention_days')
  }
  if (alertOnFailure !== undefined) {
    cols.push('alert_on_failure')
    vals.push(alertOnFailure)
    sets.push('alert_on_failure = EXCLUDED.alert_on_failure')
  }
  if (errorWorkflowId !== undefined) {
    cols.push('error_workflow_id')
    vals.push(errorWorkflowId)
    sets.push('error_workflow_id = EXCLUDED.error_workflow_id')
  }
  await outreachPool().query(`INSERT INTO workflow_settings (${cols.join(', ')}) VALUES (${vals.map((_, i) => `$${i + 1}`).join(', ')}) ON CONFLICT (id) DO UPDATE SET ${sets.join(', ')}`, vals)
  await import('./engine/failure').then(m => m.forgetGlobalFailureSettings()).catch(() => {})
  await recordEvent(null, 'workflow_settings_updated', { actor: actor.label, data: patch }).catch(() => {})
  return getGlobalSettings()
}

/** Purges finished runs (with their steps and logs) and orphaned executions past retention; at most hourly unless forced. */
export async function cleanupWorkflowData(o: { force?: boolean; now?: Date } = {}): Promise<{ runs: number; executions: number; at: string } | null> {
  const db = outreachPool()
  let runs = 0
  let executions = 0
  const at = (o.now ?? new Date()).toISOString()
  try {
    let days: number
    if (o.force) {
      days = (await getGlobalSettings()).retentionDays
      await db.query(`INSERT INTO workflow_settings (id, last_cleanup_at) VALUES ('global', now()) ON CONFLICT (id) DO UPDATE SET last_cleanup_at = now()`)
    } else {
      const claim = await db.query(
        `INSERT INTO workflow_settings (id, last_cleanup_at) VALUES ('global', now())
         ON CONFLICT (id) DO UPDATE SET last_cleanup_at = now()
         WHERE workflow_settings.last_cleanup_at IS NULL OR workflow_settings.last_cleanup_at < now() - interval '1 hour'
         RETURNING retention_days`
      )
      if (!claim.rows[0]) return null
      days = claim.rows[0].retention_days
    }
    for (let i = 0; i < MAX_BATCHES; i++) {
      const gone = await deleteRuns(
        db,
        `id IN (
           SELECT r.id FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id
           WHERE r.status IN ('completed','failed','cancelled') AND r.finished_at IS NOT NULL AND r.annotation IS NULL
             AND r.finished_at < now() - make_interval(days => COALESCE((w.settings->>'retentionDays')::int, $1))
           LIMIT ${BATCH})`,
        [days]
      )
      const n = gone.length
      runs += n
      if (n < BATCH) break
    }
    const ex = await db.query(
      `DELETE FROM workflow_executions e WHERE e.status IN ('completed','failed','cancelled') AND e.finished_at IS NOT NULL
         AND e.finished_at < now() - make_interval(days => $1)
         AND NOT EXISTS (SELECT 1 FROM workflow_runs r WHERE r.execution_id = e.id)`,
      [days]
    )
    executions = ex.rowCount ?? 0
    await db.query(`UPDATE workflow_settings SET last_cleanup = $1 WHERE id = 'global'`, [JSON.stringify({ runs, executions, at })])
    // Inbox events (WP1.3): delivered and expired ones go after 7 days; not part of the summary.
    await db.query(`DELETE FROM workflow_events WHERE status IN ('delivered', 'expired') AND COALESCE(delivered_at, created_at) < now() - interval '7 days'`).catch(() => {})
    // Insights (WP4.2): the daily stats outlive the runs; they go after 400 days.
    await db.query(`DELETE FROM workflow_stats_daily WHERE day < (now() AT TIME ZONE 'Asia/Kolkata')::date - 400`).catch(() => {})
    await import('../lost-calls').then(f => f.eraseLostCalls()).catch(e => console.error('[outreach] calls of erased contacts are still there:', (e as Error)?.message))
    await import('../reply-files').then(f => f.eraseLeftFiles()).catch(e => console.error('[outreach] files of erased contacts are still there:', (e as Error)?.message))
  } catch (e) {
    console.error('[workflow] cleanup failed', e)
  }
  return { runs, executions, at }
}
