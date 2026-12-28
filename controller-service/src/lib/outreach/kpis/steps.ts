// One workflow's step log for a period (workflow_steps, one row per node run): for the runs that started then, how many
// reached each node, failed or were held there, retried, and how long they waited at a node that parks the run. A park
// writes a 'waiting' row; the resume writes the node's next row, so a wait lasts from the one to the other.
// Test and dry runs are left out.

import type { Period } from '@/lib/overview/period'
import { outreachPool } from '../db'
import type { WorkflowGraph } from '../workflows/types'
import { int, notTest, Params } from './load'
import type { StepStat } from './workflow'

const ms = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)))

/** The graph to read the steps by: the chosen version, else the one the period's last run used, else the published one, else the draft. */
export async function loadWorkflowGraph(workflowId: string, versionId: string | null | undefined, p: Period): Promise<WorkflowGraph | null> {
  const q = new Params()
  const wf = q.add(workflowId)
  const version = q.add(versionId || null)
  const range = q.range('r.started_at', p)
  const r = await outreachPool().query(
    `SELECT COALESCE(
              (SELECT v.graph FROM workflow_versions v WHERE v.id = ${version}::uuid AND v.workflow_id = w.id),
              (SELECT v.graph FROM workflow_runs r JOIN workflow_versions v ON v.id = r.version_id
                WHERE r.workflow_id = w.id AND ${range} AND ${notTest('r')} ORDER BY r.started_at DESC LIMIT 1),
              (SELECT v.graph FROM workflow_versions v WHERE v.id = w.current_version_id),
              w.draft_graph) AS graph
       FROM workflows w WHERE w.id = ${wf}::uuid`,
    q.values
  )
  const g = r.rows[0]?.graph
  return g && typeof g === 'object' && Array.isArray(g.nodes) && Array.isArray(g.edges) ? (g as WorkflowGraph) : null
}

export async function loadStepStats(workflowId: string, versionId: string | null | undefined, p: Period): Promise<StepStat[]> {
  const q = new Params()
  const where = [`r.workflow_id = ${q.add(workflowId)}::uuid`, q.range('r.started_at', p), notTest('r')]
  if (versionId) where.push(`r.version_id = ${q.add(versionId)}::uuid`)
  const r = await outreachPool().query(
    `WITH st AS (
       SELECT s.run_id, s.node_id, s.node_type, s.status, s.attempt, s.error, s.started_at, r.status IN ('running', 'waiting') AS is_open
         FROM workflow_runs r JOIN workflow_steps s ON s.run_id = r.id
        WHERE ${where.join(' AND ')}),
     parks AS (
       SELECT run_id, node_id, min(started_at) AS parked FROM st WHERE status = 'waiting' GROUP BY run_id, node_id),
     per AS (
       SELECT st.run_id, st.node_id, max(st.node_type) AS node_type, bool_or(st.is_open) AS is_open,
              bool_or(st.status = 'error') AS erred, bool_or(st.status = 'ok') AS passed, bool_or(st.status = 'blocked') AS held,
              count(*) FILTER (WHERE st.attempt > 1) AS retries,
              pk.parked,
              min(st.started_at) FILTER (WHERE st.status IN ('ok', 'error') AND st.started_at >= pk.parked) AS moved
         FROM st LEFT JOIN parks pk ON pk.run_id = st.run_id AND pk.node_id = st.node_id
        GROUP BY st.run_id, st.node_id, pk.parked),
     errors AS (
       SELECT node_id, mode() WITHIN GROUP (ORDER BY left(error, 200)) AS top_error
         FROM st WHERE status = 'error' AND error IS NOT NULL GROUP BY node_id)
     SELECT p.node_id, max(p.node_type) AS node_type, count(*)::int AS runs,
            count(*) FILTER (WHERE p.erred AND NOT p.passed)::int AS failed,
            count(*) FILTER (WHERE p.held)::int AS held,
            COALESCE(sum(p.retries), 0)::int AS retries,
            max(e.top_error) AS top_error,
            count(*) FILTER (WHERE p.parked IS NOT NULL)::int AS waited,
            count(*) FILTER (WHERE p.parked IS NOT NULL AND p.moved IS NULL AND p.is_open)::int AS still,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY (extract(epoch FROM p.moved - p.parked) * 1000)::float8) FILTER (WHERE p.moved IS NOT NULL) AS wait_p50,
            percentile_cont(0.9) WITHIN GROUP (ORDER BY (extract(epoch FROM p.moved - p.parked) * 1000)::float8) FILTER (WHERE p.moved IS NOT NULL) AS wait_p90
       FROM per p LEFT JOIN errors e ON e.node_id = p.node_id
      GROUP BY p.node_id`,
    q.values
  )
  return r.rows.map(x => ({
    nodeId: String(x.node_id),
    type: String(x.node_type ?? ''),
    runs: int(x.runs),
    failed: int(x.failed),
    held: int(x.held),
    retries: int(x.retries),
    topError: x.top_error ? String(x.top_error) : null,
    waited: int(x.waited),
    stillWaiting: int(x.still),
    waitP50Ms: ms(x.wait_p50),
    waitP90Ms: ms(x.wait_p90),
  }))
}
