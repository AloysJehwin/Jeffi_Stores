import type { Queryable } from '../db'

// What hangs on a run: call texts, messages and logs. Named here, not left to the foreign keys: a release adds none, so live may lack them.
const TABLES = ['workflow_steps', 'workflow_run_logs', 'workflow_run_data', 'workflow_run_branches']

/** Deletes the runs `where` picks, with everything that hangs on them, in one statement. Their ids. */
export async function deleteRuns(db: Queryable, where: string, params: unknown[]): Promise<string[]> {
  const r = await db.query(
    `WITH gone AS (DELETE FROM workflow_runs WHERE ${where} RETURNING id),
          ${TABLES.map(t => `${t}_gone AS (DELETE FROM ${t} WHERE run_id IN (SELECT id FROM gone))`).join(',\n          ')}
     SELECT id FROM gone`,
    params
  )
  return r.rows.map(x => String(x.id))
}
