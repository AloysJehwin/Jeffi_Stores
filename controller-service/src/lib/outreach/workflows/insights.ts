import { outreachPool } from '../db'
import { oldestOverdueSeconds } from './engine/cron'

// Insights (WP4.2): workflow_stats_daily is rolled up hourly from runs and steps and outlives retention, so it is the only
// history of rates. Days are Asia/Kolkata days (the controller's business day).

const IST_MS = 5.5 * 3600_000
const DAY_MS = 86_400_000
const MAX_BACKFILL_DAYS = 7
export const ALERT_MIN_RUNS = 20
export const ALERT_FACTOR = 2

export interface StatError { nodeId: string; nodeType: string; error: string; count: number }
export interface DayStat { day: string; started: number; completed: number; failed: number; cancelled: number; p50Ms: number | null; p95Ms: number | null; steps: number }

export const istDay = (d: Date) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10)
const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)

/** The days a rollup recomputes: today, yesterday and every day since the last rollup (at most 7 back). Older days keep the row they have, as their runs may be gone. */
export function daysToRoll(today: string, lastDay: string | null): string[] {
  const yesterday = shiftDay(today, -1)
  const floor = shiftDay(today, -MAX_BACKFILL_DAYS)
  let start = lastDay ? (lastDay < floor ? floor : lastDay) : floor
  if (start > yesterday) start = yesterday
  const out: string[] = []
  for (let d = start; d <= today; d = shiftDay(d, 1)) out.push(d)
  return out
}

// One row per workflow with runs that started on $1 (IST). The update is skipped when fewer runs are left than the row
// already counts (retention removed some), so a past day is never lowered or zeroed. Test and dry runs are left out.
export const ROLLUP_SQL = `
WITH runs AS (
  SELECT r.id, r.workflow_id, r.status, r.steps,
         CASE WHEN r.finished_at IS NOT NULL THEN EXTRACT(EPOCH FROM (r.finished_at - r.started_at)) * 1000 END AS ms
    FROM workflow_runs r
   WHERE (r.started_at AT TIME ZONE 'Asia/Kolkata')::date = $1::date AND NOT r.is_test AND NOT COALESCE(r.is_dry, false)
),
agg AS (
  SELECT workflow_id, count(*)::int AS started,
         (count(*) FILTER (WHERE status = 'completed'))::int AS completed,
         (count(*) FILTER (WHERE status = 'failed'))::int AS failed,
         (count(*) FILTER (WHERE status = 'cancelled'))::int AS cancelled,
         (percentile_cont(0.5) WITHIN GROUP (ORDER BY ms))::int AS p50_ms,
         (percentile_cont(0.95) WITHIN GROUP (ORDER BY ms))::int AS p95_ms,
         COALESCE(sum(steps), 0)::int AS steps
    FROM runs GROUP BY workflow_id
),
errs AS (
  SELECT workflow_id,
         jsonb_agg(jsonb_build_object('nodeId', node_id, 'nodeType', node_type, 'error', error, 'count', c) ORDER BY c DESC) AS errors
    FROM (
      SELECT r.workflow_id, s.node_id, s.node_type, left(COALESCE(s.error, ''), 160) AS error, count(*) AS c,
             row_number() OVER (PARTITION BY r.workflow_id ORDER BY count(*) DESC) AS rn
        FROM runs r JOIN workflow_steps s ON s.run_id = r.id
       WHERE s.status = 'error'
       GROUP BY r.workflow_id, s.node_id, s.node_type, left(COALESCE(s.error, ''), 160)
    ) t WHERE rn <= 10 GROUP BY workflow_id
)
INSERT INTO workflow_stats_daily (workflow_id, day, started, completed, failed, cancelled, p50_ms, p95_ms, steps, errors, updated_at)
SELECT a.workflow_id, $1::date, a.started, a.completed, a.failed, a.cancelled, a.p50_ms, a.p95_ms, a.steps, COALESCE(e.errors, '[]'::jsonb), now()
  FROM agg a LEFT JOIN errs e ON e.workflow_id = a.workflow_id
ON CONFLICT (workflow_id, day) DO UPDATE SET
  started = EXCLUDED.started, completed = EXCLUDED.completed, failed = EXCLUDED.failed, cancelled = EXCLUDED.cancelled,
  p50_ms = EXCLUDED.p50_ms, p95_ms = EXCLUDED.p95_ms, steps = EXCLUDED.steps, errors = EXCLUDED.errors, updated_at = now()
WHERE EXCLUDED.started >= workflow_stats_daily.started`

/** Failure rate today at least double the trailing 7-day rate, with at least 20 runs today. */
export function shouldAlert(t: { todayStarted: number; todayFailed: number; priorStarted: number; priorFailed: number }): boolean {
  if (t.todayStarted < ALERT_MIN_RUNS || t.todayFailed <= 0) return false
  const today = t.todayFailed / t.todayStarted
  const prior = t.priorStarted > 0 ? t.priorFailed / t.priorStarted : 0
  return today >= ALERT_FACTOR * prior
}

/** One bell per workflow per day: the notification's entity_id carries the day and is looked up whether read or not. */
async function alertFailureSpike(workflowId: string, name: string, day: string, todayRate: number, priorRate: number): Promise<boolean> {
  const key = `${workflowId}:${day}`
  const seen = await outreachPool().query(`SELECT 1 FROM admin_notifications WHERE type = 'workflow_failure_spike' AND entity_type = 'workflow' AND entity_id = $1 LIMIT 1`, [key])
  if (seen.rowCount) return false
  const { createAdminNotification } = await import('@/lib/shared/admin-notify')
  await createAdminNotification({
    type: 'workflow_failure_spike',
    category: 'support',
    title: `${name} is failing more than usual`,
    message: `${Math.round(todayRate * 100)}% of today's runs failed, against ${Math.round(priorRate * 100)}% over the last 7 days.`,
    link: '/workflows?tab=insights',
    entityType: 'workflow',
    entityId: key,
    severity: 'warning',
  })
  return true
}

export interface RollupResult { days: string[]; rows: number; alerts: number }

/** Re-computes today, yesterday and any day since the last rollup; raises failure-spike alerts. The lag alert stays in the worker. */
export async function rollupStats(now: Date = new Date()): Promise<RollupResult> {
  const db = outreachPool()
  const today = istDay(now)
  const last = await db.query(`SELECT max(day)::text AS day FROM workflow_stats_daily`)
  const days = daysToRoll(today, (last.rows[0]?.day as string | null) ?? null)
  let rows = 0
  for (const day of days) rows += (await db.query(ROLLUP_SQL, [day])).rowCount ?? 0

  let alerts = 0
  const cmp = await db.query(
    `SELECT t.workflow_id, w.name, t.started AS today_started, t.failed AS today_failed,
            COALESCE(p.started, 0) AS prior_started, COALESCE(p.failed, 0) AS prior_failed
       FROM workflow_stats_daily t
       JOIN workflows w ON w.id = t.workflow_id
       LEFT JOIN (SELECT workflow_id, sum(started)::int AS started, sum(failed)::int AS failed FROM workflow_stats_daily
                   WHERE day >= $1::date - 7 AND day < $1::date GROUP BY workflow_id) p ON p.workflow_id = t.workflow_id
      WHERE t.day = $1::date AND t.started >= $2`,
    [today, ALERT_MIN_RUNS]
  )
  for (const r of cmp.rows) {
    const c = { todayStarted: Number(r.today_started), todayFailed: Number(r.today_failed), priorStarted: Number(r.prior_started), priorFailed: Number(r.prior_failed) }
    if (!shouldAlert(c)) continue
    try {
      if (await alertFailureSpike(r.workflow_id, r.name, today, c.todayFailed / c.todayStarted, c.priorStarted ? c.priorFailed / c.priorStarted : 0)) alerts++
    } catch {
      /* an alert never fails the rollup */
    }
  }

  let health: WorkerHealth | null = null
  try {
    health = await workerHealth(now)
  } catch {
    /* the log line is best effort */
  }
  // Read by Coroot from the pod logs.
  console.log(JSON.stringify({ event: 'workflow_insights', days: days.length, rows, alerts, lagSeconds: health?.lagSeconds ?? null, advancesPerMinute: health?.advancesPerMinute ?? null, inboxPending: health?.inbox.pending ?? null, inboxUnmatched: health?.inbox.unmatched ?? null, poisonRuns: health?.poisonRuns ?? null }))
  return { days, rows, alerts }
}

export interface WorkerHealth {
  lagSeconds: number
  advancesPerMinute: number
  leaseLosses: number
  poisonRuns: number
  inbox: { pending: number; unmatched: number }
}

export async function workerHealth(now: Date = new Date()): Promise<WorkerHealth> {
  const db = outreachPool()
  const [lag, adv, lost, poison, inbox] = await Promise.all([
    oldestOverdueSeconds(now),
    db.query(`SELECT count(*)::int AS n FROM workflow_steps WHERE started_at >= $1::timestamptz - interval '10 minutes'`, [now]),
    // The engine logs a lost lease as a run log line of this text; lines of runs already deleted are gone.
    db.query(`SELECT count(*)::int AS n FROM workflow_run_logs WHERE created_at >= $1::timestamptz - interval '1 hour' AND message LIKE 'lease lost%'`, [now]),
    db.query(`SELECT count(*)::int AS n FROM workflow_runs WHERE status IN ('running', 'waiting') AND advance_errors >= 3`),
    db.query(`SELECT status, count(*)::int AS n FROM workflow_events WHERE status IN ('pending', 'unmatched') GROUP BY status`),
  ])
  const by = Object.fromEntries(inbox.rows.map((r: { status: string; n: number }) => [r.status, Number(r.n)]))
  return {
    lagSeconds: lag,
    advancesPerMinute: Math.round((Number(adv.rows[0]?.n ?? 0) / 10) * 10) / 10,
    leaseLosses: Number(lost.rows[0]?.n ?? 0),
    poisonRuns: Number(poison.rows[0]?.n ?? 0),
    inbox: { pending: by.pending ?? 0, unmatched: by.unmatched ?? 0 },
  }
}

export interface Insights {
  days: number
  workflowId: string | null
  series: DayStat[]
  totals: { started: number; completed: number; failed: number; cancelled: number; steps: number; failureRate: number; p50Ms: number | null; p95Ms: number | null }
  slowestNodes: { nodeId: string; nodeType: string; count: number; avgMs: number; p95Ms: number }[]
  errors: StatError[]
  health: WorkerHealth
}

/** The daily series (zero-filled), totals, slowest nodes of the last 7 days still present, most common errors, and the worker's health. Across workflows a day's p50/p95 is the highest of them. */
export async function getInsights(o: { workflowId?: string | null; days?: number; now?: Date } = {}): Promise<Insights> {
  const db = outreachPool()
  const now = o.now ?? new Date()
  const days = [7, 30, 90].includes(o.days ?? 30) ? (o.days ?? 30) : 30
  const wf = o.workflowId ?? null
  const today = istDay(now)
  const from = shiftDay(today, -(days - 1))
  const [daily, nodes, health] = await Promise.all([
    db.query(
      `SELECT day::text AS day, sum(started)::int AS started, sum(completed)::int AS completed, sum(failed)::int AS failed, sum(cancelled)::int AS cancelled, sum(steps)::int AS steps,
              max(p50_ms) AS p50_ms, max(p95_ms) AS p95_ms,
              COALESCE(jsonb_agg(errors) FILTER (WHERE jsonb_array_length(errors) > 0), '[]'::jsonb) AS errors
         FROM workflow_stats_daily WHERE day >= $1::date AND day <= $2::date AND ($3::uuid IS NULL OR workflow_id = $3::uuid)
        GROUP BY day ORDER BY day`,
      [from, today, wf]
    ),
    db.query(
      `SELECT s.node_id, s.node_type, count(*)::int AS n,
              avg(EXTRACT(EPOCH FROM (s.finished_at - s.started_at)) * 1000)::int AS avg_ms,
              (percentile_cont(0.95) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (s.finished_at - s.started_at)) * 1000))::int AS p95_ms
         FROM workflow_steps s JOIN workflow_runs r ON r.id = s.run_id
        WHERE s.finished_at IS NOT NULL AND s.status IN ('ok', 'error') AND s.started_at >= $1::timestamptz - interval '7 days' AND ($2::uuid IS NULL OR r.workflow_id = $2::uuid)
        GROUP BY s.node_id, s.node_type ORDER BY avg_ms DESC NULLS LAST LIMIT 10`,
      [now, wf]
    ),
    workerHealth(now),
  ])
  const byDay = new Map<string, Record<string, unknown>>(daily.rows.map((r: Record<string, unknown>) => [String(r.day), r]))
  const series: DayStat[] = []
  for (let d = from; d <= today; d = shiftDay(d, 1)) {
    const r = byDay.get(d)
    series.push({ day: d, started: Number(r?.started ?? 0), completed: Number(r?.completed ?? 0), failed: Number(r?.failed ?? 0), cancelled: Number(r?.cancelled ?? 0), p50Ms: r?.p50_ms == null ? null : Number(r.p50_ms), p95Ms: r?.p95_ms == null ? null : Number(r.p95_ms), steps: Number(r?.steps ?? 0) })
  }
  const sum = (k: 'started' | 'completed' | 'failed' | 'cancelled' | 'steps') => series.reduce((a, d) => a + d[k], 0)
  const started = sum('started')
  const p95s = series.map(d => d.p95Ms).filter((v): v is number => v != null)
  const p50s = series.map(d => d.p50Ms).filter((v): v is number => v != null)
  const merged = new Map<string, StatError>()
  for (const r of daily.rows) {
    for (const list of (r.errors as StatError[][]) ?? []) {
      for (const e of list) {
        const k = `${e.nodeId}|${e.error}`
        const cur = merged.get(k)
        if (cur) cur.count += Number(e.count)
        else merged.set(k, { nodeId: e.nodeId, nodeType: e.nodeType, error: e.error, count: Number(e.count) })
      }
    }
  }
  return {
    days,
    workflowId: wf,
    series,
    totals: { started, completed: sum('completed'), failed: sum('failed'), cancelled: sum('cancelled'), steps: sum('steps'), failureRate: started ? sum('failed') / started : 0, p50Ms: p50s.length ? Math.max(...p50s) : null, p95Ms: p95s.length ? Math.max(...p95s) : null },
    slowestNodes: nodes.rows.map((r: Record<string, unknown>) => ({ nodeId: String(r.node_id), nodeType: String(r.node_type), count: Number(r.n), avgMs: Number(r.avg_ms ?? 0), p95Ms: Number(r.p95_ms ?? 0) })),
    errors: [...merged.values()].sort((a, b) => b.count - a.count).slice(0, 10),
    health,
  }
}
