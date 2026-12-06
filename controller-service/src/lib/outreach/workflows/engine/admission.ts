import { outreachPool } from '../../db'
import { isTestRecipient } from '../test-numbers'
import type { WorkflowRowFull, WorkflowRunRow } from '../types'

const HELD_RETRY_MS = 60_000

// ---- admission (concurrency and hourly limits) ----

/** Lets the run take its first step, or says when to try again. Runs that already took steps are always let in. */
export async function admit(run: WorkflowRunRow, wf: WorkflowRowFull): Promise<{ until: string; reason: string } | null> {
  if (run.admitted_at) return null
  const maxC = wf.settings?.maxConcurrentRuns ?? null
  const maxH = wf.settings?.maxRunsPerHour ?? null
  if (run.steps > 0 || run.is_dry || (!maxC && !maxH) || (await forTestNumber(run, wf))) {
    run.admitted_at = new Date().toISOString()
    return null
  }
  const client = await outreachPool().connect()
  try {
    await client.query('BEGIN')
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`workflow-admit:${wf.id}`])
    if (maxC) {
      const c = await client.query(`SELECT count(*)::int AS n FROM workflow_runs WHERE workflow_id = $1 AND status IN ('running', 'waiting') AND admitted_at IS NOT NULL AND NOT is_dry AND id <> $2`, [wf.id, run.id])
      if (Number(c.rows[0]?.n ?? 0) >= maxC) {
        await client.query('ROLLBACK')
        return { until: new Date(Date.now() + HELD_RETRY_MS).toISOString(), reason: 'concurrency_limit' }
      }
    }
    if (maxH) {
      const h = await client.query(`SELECT count(*)::int AS n, min(admitted_at) AS first FROM workflow_runs WHERE workflow_id = $1 AND NOT is_dry AND admitted_at > now() - interval '1 hour'`, [wf.id])
      if (Number(h.rows[0]?.n ?? 0) >= maxH) {
        await client.query('ROLLBACK')
        const first = h.rows[0]?.first ? new Date(h.rows[0].first).getTime() : Date.now()
        return { until: new Date(Math.max(first + 3_600_000 + 1000, Date.now() + HELD_RETRY_MS)).toISOString(), reason: 'rate_limited' }
      }
    }
    const a = await client.query(`UPDATE workflow_runs SET admitted_at = now() WHERE id = $1 RETURNING admitted_at`, [run.id])
    await client.query('COMMIT')
    const at = a.rows[0]?.admitted_at
    run.admitted_at = at instanceof Date ? at.toISOString() : String(at ?? new Date().toISOString())
    return null
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

/** A run for one of the test numbers is never held by the workflow's limits. */
async function forTestNumber(run: WorkflowRunRow, wf: WorkflowRowFull): Promise<boolean> {
  if (run.subject_type !== 'contact' || !run.subject_id) return false
  const r = await outreachPool().query(`SELECT phone FROM outreach_contacts WHERE id = $1`, [run.subject_id])
  return isTestRecipient(r.rows?.[0]?.phone, wf.settings)
}
