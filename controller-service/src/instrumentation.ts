import { register as registerApp } from '@/instrumentation'

export { onRequestError } from '@/instrumentation'

export async function register() {
  await registerApp()
  // A positive check, so the edge build drops the import. Local dev only (local-tick.ts).
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.LOCAL_WORKFLOW_WORKER === '1') {
    const { startLocalTick } = await import('@controller/lib/outreach/workflows/local-tick')
    startLocalTick()
  }
}
