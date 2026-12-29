// One workflow's step log for a period (workflow_steps, one row per node run): for the runs that started then, how many
// reached each node, failed or were held there, retried, and how long they waited at a node that parks the run. A park
// writes a 'waiting' row and lasts to the node's next row, its resume (a re-wait goes on with it). A timer writes one
// 'ok' row with the time it holds the run until and lasts to the run's next step, or to wake_at while the run stands there.
// Test and dry runs are left out, or with `tests` only test runs count. An ask step's exits say how its question went.

import type { Period } from '@/lib/overview/period'
import { outreachPool } from '../db'
import type { WorkflowGraph } from '../workflows/types'
import { int, Params, runSide } from './load'
import { ASK_STEP } from './profile'
import type { StepStat } from './workflow'

const ms = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)))

/** The graph to read the steps by: the chosen version, else the one the period's last run used, else the published one, else the draft. */
export async function loadWorkflowGraph(workflowId: string, versionId: string | null | undefined, p: Period, tests = false): Promise<WorkflowGraph | null> {
  const q = new Params()
  const wf = q.add(workflowId)
  const version = q.add(versionId || null)
  const range = q.range('r.started_at', p)
  const r = await outreachPool().query(
    `SELECT COALESCE(
              (SELECT v.graph FROM workflow_versions v WHERE v.id = ${version}::uuid AND v.workflow_id = w.id),
              (SELECT v.graph FROM workflow_runs r JOIN workflow_versions v ON v.id = r.version_id
                WHERE r.workflow_id = w.id AND ${range} AND ${runSide('r', tests)} ORDER BY r.started_at DESC LIMIT 1),
              (SELECT v.graph FROM workflow_versions v WHERE v.id = w.current_version_id),
              w.draft_graph) AS graph
       FROM workflows w WHERE w.id = ${wf}::uuid`,
    q.values
  )
  const g = r.rows[0]?.graph
  return g && typeof g === 'object' && Array.isArray(g.nodes) && Array.isArray(g.edges) ? (g as WorkflowGraph) : null
}

export async function loadStepStats(workflowId: string, versionId: string | null | undefined, p: Period, tests = false): Promise<StepStat[]> {
  const q = new Params()
  const where = [`r.workflow_id = ${q.add(workflowId)}::uuid`, q.range('r.started_at', p), runSide('r', tests)]
  if (versionId) where.push(`r.version_id = ${q.add(versionId)}::uuid`)
  const r = await outreachPool().query(
    `WITH st AS (
       SELECT s.id, s.run_id, s.node_id, s.node_type, s.status, s.port, s.attempt, s.error, s.started_at, s.branch_id,
              r.status IN ('running', 'waiting') AS is_open, r.wake_at,
              CASE WHEN s.status = 'ok' AND s.port = 'out' AND s.output = jsonb_build_object('until', s.output->'until') AND s.output->>'until' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
                   THEN (s.output->>'until')::timestamptz END AS until_at
         FROM workflow_runs r JOIN workflow_steps s ON s.run_id = r.id
        WHERE ${where.join(' AND ')}),
     seq AS (
       SELECT st.*, lag(st.status) OVER w AS prev,
              min(st.started_at) FILTER (WHERE st.status IN ('ok', 'error')) OVER (w ROWS BETWEEN 1 FOLLOWING AND UNBOUNDED FOLLOWING) AS resumed,
              lead(st.started_at) OVER (PARTITION BY st.run_id, st.branch_id ORDER BY st.started_at, st.id) AS next_at
         FROM st WINDOW w AS (PARTITION BY st.run_id, st.node_id ORDER BY st.started_at, st.id)),
     waits AS (
       SELECT run_id, node_id, started_at AS parked, resumed AS moved, is_open AND resumed IS NULL AS still
         FROM seq WHERE status = 'waiting' AND prev IS DISTINCT FROM 'waiting'
       UNION ALL
       SELECT run_id, node_id, started_at, COALESCE(next_at, CASE WHEN is_open THEN COALESCE(wake_at, until_at) END), is_open AND next_at IS NULL
         FROM seq WHERE until_at > started_at),
     waited AS (
       SELECT run_id, node_id, bool_or(still) AS still FROM waits GROUP BY run_id, node_id),
     spread AS (
       SELECT node_id, percentile_cont(0.5) WITHIN GROUP (ORDER BY ms) AS wait_p50, percentile_cont(0.9) WITHIN GROUP (ORDER BY ms) AS wait_p90
         FROM (SELECT node_id, (extract(epoch FROM moved - parked) * 1000)::float8 AS ms FROM waits WHERE moved IS NOT NULL) x
        GROUP BY node_id),
     per AS (
       SELECT st.run_id, st.node_id, max(st.node_type) AS node_type,
              bool_or(st.status = 'error') AS erred, bool_or(st.status = 'ok') AS passed, bool_or(st.status = 'blocked') AS held,
              count(*) FILTER (WHERE st.attempt > 1) AS retries,
              bool_or(st.port = 'answered') AS answered, bool_or(st.port = 'no_answer') AS no_answer, bool_or(st.port = 'stopped') AS stopped
         FROM st GROUP BY st.run_id, st.node_id),
     errors AS (
       SELECT node_id, mode() WITHIN GROUP (ORDER BY left(error, 200)) AS top_error
         FROM st WHERE status = 'error' AND error IS NOT NULL GROUP BY node_id)
     SELECT p.node_id, max(p.node_type) AS node_type, count(*)::int AS runs,
            count(*) FILTER (WHERE p.erred AND NOT p.passed)::int AS failed,
            count(*) FILTER (WHERE p.held)::int AS held,
            COALESCE(sum(p.retries), 0)::int AS retries,
            max(e.top_error) AS top_error,
            count(wd.run_id)::int AS waited,
            count(*) FILTER (WHERE wd.still)::int AS still,
            -- Exits among the runs that asked: a run stopped before sending asked nothing.
            count(*) FILTER (WHERE wd.run_id IS NOT NULL AND p.answered)::int AS answered, count(*) FILTER (WHERE wd.run_id IS NOT NULL AND p.no_answer)::int AS no_answer,
            count(*) FILTER (WHERE wd.run_id IS NOT NULL AND p.stopped)::int AS stopped,
            max(sp.wait_p50) AS wait_p50, max(sp.wait_p90) AS wait_p90
       FROM per p LEFT JOIN waited wd ON wd.run_id = p.run_id AND wd.node_id = p.node_id
       LEFT JOIN errors e ON e.node_id = p.node_id LEFT JOIN spread sp ON sp.node_id = p.node_id
      GROUP BY p.node_id`,
    q.values
  )
  return r.rows.map(x => ({
    nodeId: String(x.node_id),
    type: String(x.node_type ?? ''),
    ...(x.node_type === ASK_STEP ? { exits: { answered: int(x.answered), noAnswer: int(x.no_answer), stopped: int(x.stopped) } } : {}),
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
