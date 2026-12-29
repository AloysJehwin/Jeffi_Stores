// Redis is imported dynamically below — only in the nodejs runtime — because
// ioredis uses Node.js APIs (process.version.charCodeAt) that are unavailable
// in the edge runtime and cause a module evaluation crash if imported at the
// top level of instrumentation.ts (which Turbopack evaluates in both runtimes).

import { onClose, onStop, trackWork } from '@jeffi/tenancy/src/lifecycle'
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

// The pools the app caches on globalThis, and Redis. infra/deploy/next-cluster-server.js runs this once requests have finished.
async function closeConnections() {
  type Pool = { end: () => Promise<unknown> }
  const g = globalThis as unknown as { __appPool?: Pool | null; __cpPool?: Pool; __tenantPools?: Map<string, Pool> }
  const pools = [g.__appPool, g.__cpPool, ...Array.from(g.__tenantPools?.values() ?? [])]
  const { getRedisClient } = await import('@/lib/shared/redis')
  await Promise.allSettled([...pools.map(p => p?.end()), getRedisClient().quit?.()])
}

export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  onClose(closeConnections)
  // `next start` has no cluster-server.js around it. A block on NEXT_RUNTIME, so the edge build drops the import.
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.NODE_ENV === 'production' && process.env.NEXT_PHASE !== 'phase-production-build') {
    const { drainNextStart } = await import('@jeffi/tenancy/src/node-shutdown')
    drainNextStart()
  }
  // Tracing, metrics and JSON logs (infra/docs/plans/infra/OBSERVABILITY.md); a no-op without an OTLP endpoint.
  // The imports sit in a positive block because only that lets the edge build drop them.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      const { startNextTelemetry } = await import('@jeffi/telemetry/next')
      const { slugFromHost } = await import('@jeffi/tenancy/src/hosts')
      const { log, shutdownTelemetry } = await import('@jeffi/telemetry')
      warn = (msg, fields) => log.warn(msg, fields)
      await startNextTelemetry({ app: process.env.JEFFI_APP, tenantFromHost: host => slugFromHost(host).slug })
      onClose(shutdownTelemetry)
    } catch (err) {
      console.error('[telemetry] not started:', err)
    }
    // Outbox relay until a drain; tracked so the drain waits for a running tick.
    const { startOutboxRelay } = await import('@/lib/reliability/relay')
    onStop(startOutboxRelay(trackWork))
  }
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
    const first = setTimeout(() => {
      callCron(job.id, job.path, job.method, job.lockTtlMs)
      const every = setInterval(() => callCron(job.id, job.path, job.method, job.lockTtlMs), job.intervalMs)
      onStop(() => clearInterval(every))
    }, job.startDelayMs)
    // A draining pod starts no more jobs.
    onStop(() => clearTimeout(first))
  }
}
