// Redis is imported dynamically below — only in the nodejs runtime — because
// ioredis uses Node.js APIs (process.version.charCodeAt) that are unavailable
// in the edge runtime and cause a module evaluation crash if imported at the
// top level of instrumentation.ts (which Turbopack evaluates in both runtimes).

import { CRON_JOBS, inProcessCronEnabled } from '@/lib/shared/cron-jobs'

type Warn = (msg: string, fields: Record<string, unknown>) => void
let warn: Warn = () => {}

export async function onRequestError(
  error: unknown,
  request: { path: string; method: string },
  context: { routePath?: string; routeType?: string }
) {
  // A positive check, so the edge build drops the Node-only import.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { logRequestError } = await import('@jeffi/telemetry/next')
    logRequestError(error, request, context)
  }
}

export async function register() {
  // Tracing, metrics and JSON logs (docs/plans/infra/OBSERVABILITY.md); a no-op without an OTLP endpoint.
  // The imports sit in a positive block because only that lets the edge build drop them.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      const { startNextTelemetry } = await import('@jeffi/telemetry/next')
      const { slugFromHost } = await import('@jeffi/tenancy/src/hosts')
      const { log } = await import('@jeffi/telemetry')
      warn = (msg, fields) => log.warn(msg, fields)
      await startNextTelemetry({ app: process.env.JEFFI_APP, tenantFromHost: host => slugFromHost(host).slug })
    } catch (err) {
      console.error('[telemetry] not started:', err)
    }
  }
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  // Only the controller runs the schedule; every other app would fire each job again.
  const app = process.env.JEFFI_APP
  if (!inProcessCronEnabled() || (app && app !== 'controller')) return

  const CRON_SECRET = process.env.CRON_SECRET
  const APP_URL = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL

  if (!CRON_SECRET || !APP_URL) return

  const recordRun = async (jobId: string, ok: boolean, errorMsg?: string, detail?: unknown) => {
    try {
      await fetch(`${APP_URL}/api/internal/cron-record`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${CRON_SECRET}` },
        body: JSON.stringify({ jobId, ok, errorMsg, detail }),
      })
    } catch {}
  }

  // Acquire a distributed Redis lock for the given job.
  // Returns true if this instance won the lock and should run the job.
  // TTL slightly shorter than the cron interval so the lock expires before next run.
  // Redis is imported dynamically so ioredis is never evaluated in the edge runtime.
  const acquireLock = async (jobId: string, ttlMs: number): Promise<boolean> => {
    try {
      const { default: redis } = await import('@/lib/shared/redis')
      const key = `cron:lock:${jobId}`
      const result = await redis.set(key, '1', 'PX', ttlMs, 'NX' as any)
      return result === 'OK'
    } catch {
      // Redis unavailable — allow execution to avoid starvation
      return true
    }
  }

  const callCron = async (jobId: string, path: string, method: 'GET' | 'POST', lockTtlMs: number) => {
    const won = await acquireLock(jobId, lockTtlMs)
    if (!won) return // Another instance is already running this job

    try {
      const res = await fetch(`${APP_URL}${path}`, {
        method,
        headers: { Authorization: `Bearer ${CRON_SECRET}` },
      })
      let body: unknown
      try {
        body = await res.json()
      } catch {
        body = undefined
      }
      if (!res.ok) warn('cron job failed', { job: jobId, status: res.status })
      await recordRun(jobId, res.ok, res.ok ? undefined : `HTTP ${res.status}`, body)
    } catch (err: any) {
      warn('cron job failed', { job: jobId, err })
      await recordRun(jobId, false, err?.message || 'fetch failed')
    }
  }

  // One staggered setTimeout per registered job, then its steady interval. The registry is the
  // single source for ids/paths/intervals so the recorder and status page always agree.
  for (const job of CRON_JOBS) {
    if (job.k8sOnly) continue
    setTimeout(() => {
      callCron(job.id, job.path, job.method, job.lockTtlMs)
      setInterval(() => callCron(job.id, job.path, job.method, job.lockTtlMs), job.intervalMs)
    }, job.startDelayMs)
  }
}
