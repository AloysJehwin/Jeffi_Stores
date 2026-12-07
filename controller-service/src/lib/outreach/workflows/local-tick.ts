import { advanceDueRuns } from './engine/cron'

// The workflow worker runs only from the k8s CronJob, so on `npm run dev` a held or delayed run never moves.
// LOCAL_WORKFLOW_WORKER=1 on a dev server advances due TEST runs every minute; never live runs (a laptop holds real
// leads), never in production. instrumentation.ts starts it.

export const LOCAL_TICK_MS = 60_000
const BUDGET_MS = 40_000

type Env = Record<string, string | undefined>
type G = { __jeffiLocalWorkflowTick?: () => void }

export function localTickEnabled(env: Env = process.env): boolean {
  return env.LOCAL_WORKFLOW_WORKER === '1' && env.NODE_ENV !== 'production'
}

/** One pass: due test runs, for at most 40 s. */
export async function localTick(now: () => number = Date.now) {
  const deadline = now() + BUDGET_MS
  return advanceDueRuns(new Date(now()), { testOnly: true, stop: () => now() >= deadline })
}

/** Starts the tick once per process (a dev reload keeps the first); returns its stop, or null when off. */
export function startLocalTick(o: { env?: Env; every?: number; tick?: () => Promise<{ advanced: number; failed: number }> } = {}): (() => void) | null {
  if (!localTickEnabled(o.env)) return null
  const g = globalThis as G
  if (g.__jeffiLocalWorkflowTick) return g.__jeffiLocalWorkflowTick
  const tick = o.tick ?? (() => localTick())
  let busy = false
  const timer = setInterval(async () => {
    if (busy) return
    busy = true
    try {
      const r = await tick()
      if (r.advanced || r.failed) console.info(`[workflow] local tick: ${r.advanced} advanced, ${r.failed} failed`)
    } catch (e) {
      console.error('[workflow] local tick failed', (e as Error)?.message ?? e)
    } finally {
      busy = false
    }
  }, o.every ?? LOCAL_TICK_MS)
  timer.unref?.()
  const stop = () => {
    clearInterval(timer)
    delete g.__jeffiLocalWorkflowTick
  }
  g.__jeffiLocalWorkflowTick = stop
  console.info('[workflow] local tick on: due test runs advance every minute (LOCAL_WORKFLOW_WORKER=1)')
  return stop
}
