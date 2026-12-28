import { query, queryMany, queryOne } from '@/lib/shared/db'
import { CRON_JOB_IDS } from '@/lib/shared/cron-jobs'

const KEPT = 50
/** Failures kept beyond the newest runs: a job that runs every minute would push its reasons out within the hour. */
const OLDER_FAILURES = 20

export type CronOutcome = { ok: boolean; error?: string }
type Entry = { t: string; ok: boolean; err?: string; detail?: unknown }
type FanOut = { mode?: unknown; ran?: number; results?: Array<{ slug?: string; status?: string; detail?: string }> }

/** What a run came to. The fan-out answers 200 even when a store's run failed; its record says so, with the reason. */
export function cronOutcome(ok: boolean, errorMsg?: string, detail?: unknown): CronOutcome {
  if (!ok) return { ok: false, error: errorMsg }
  const run = detail as FanOut | null | undefined
  const failed = run && typeof run.mode === 'string' && Array.isArray(run.results) ? run.results.filter(r => r?.status === 'failed') : []
  if (!failed.length) return { ok: true }
  return { ok: false, error: `failed in ${failed.length} of ${run!.ran ?? run!.results!.length} stores; ${failed[0].slug}: ${failed[0].detail ?? 'no reason given'}` }
}

// Record a cron job run into the CURRENT store's site_settings (tenant pool via db.ts — the store is
// whatever ensureTenantContext resolves: the ALS tenant when called in-process, or the Host-resolved
// tenant when called from the HTTP cron-record route). Shared by /api/internal/cron-record (k8s path)
// and the in-process manual trigger so both write identical cron_last_* keys + a rolling log.
export async function recordCronRun(
  jobId: string,
  ok: boolean,
  errorMsg?: string,
  detail?: unknown
): Promise<CronOutcome> {
  const run = cronOutcome(ok, errorMsg, detail)
  const now = new Date().toISOString()
  const upserts: Array<[string, string]> = [
    [`cron_last_run_${jobId}`, now],
    [`cron_last_status_${jobId}`, run.ok ? 'ok' : 'error'],
    [`cron_last_error_${jobId}`, run.error ? String(run.error).slice(0, 500) : ''],
  ]
  for (const [key, value] of upserts) {
    await query(
      `INSERT INTO site_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [key, value]
    )
  }

  const logKey = `cron_log_${jobId}`
  const existing = await queryOne<{ value: string }>(`SELECT value FROM site_settings WHERE key = $1`, [logKey])
  let entries: Entry[] = []
  try {
    entries = existing ? JSON.parse(existing.value) : []
  } catch {
    entries = []
  }
  entries.unshift({
    t: now,
    ok: run.ok,
    err: run.error ? String(run.error).slice(0, 200) : undefined,
    ...(detail !== undefined ? { detail } : {}),
  })
  entries = [...entries.slice(0, KEPT), ...entries.slice(KEPT).filter(e => !e.ok).slice(0, OLDER_FAILURES)]
  await query(
    `INSERT INTO site_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [logKey, JSON.stringify(entries)]
  )
  return run
}

/** Each job's last recorded run (ISO), for the cron runner: what was missed while it was away. */
export async function lastCronRuns(): Promise<Record<string, string>> {
  const rows = await queryMany<{ key: string; value: string }>(`SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`, [
    CRON_JOB_IDS.map(id => `cron_last_run_${id}`),
  ])
  return Object.fromEntries(rows.map(r => [r.key.slice('cron_last_run_'.length), r.value]))
}
