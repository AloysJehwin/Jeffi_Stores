// What the open health endpoints may say, and the drain. The gateway builds on its own, so it can't use
// infra/shared/tenancy's lifecycle.

export const state = { draining: false }

const scrub = (text: string) =>
  text
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s;,'"()]+/gi, '<url>')
    .replace(/\b(ENOTFOUND|EAI_AGAIN) [^\s;,)]+/g, '$1 <host>')
    .replace(/\[[0-9a-f:]+\](:\d+)?|\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/gi, '<host>')

/** A health body without backend URLs, IPs or host names; failure reasons keep their codes. */
export function redacted(value: unknown): unknown {
  if (typeof value === 'string') return scrub(value)
  if (Array.isArray(value)) return value.map(redacted)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value).filter(([k]) => k !== 'urls' && k !== 'active').map(([k, v]) => [k, redacted(v)]),
  )
}

// 135s, not the other services' 20s: model calls run for minutes, and the pod's grace period is 150s (preStop 5s).
export function shutdownGraceMs(): number {
  const raw = process.env.SHUTDOWN_GRACE_MS
  const n = Number(raw)
  return raw && Number.isFinite(n) && n >= 0 ? n : 135_000
}

export interface DrainParts {
  server: { close: (done: () => void) => unknown; closeIdleConnections?: () => void }
  /** Pollers and probes. */
  stop: () => void
  /** Requests of this replica still waiting on a queued job. */
  waiting: () => number
  closeWorker: () => Promise<unknown>
  closeClients: () => Promise<unknown>
}

const sleep = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms) })

async function within(p: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([p.catch(() => undefined), new Promise<void>(resolve => { timer = setTimeout(resolve, Math.max(0, ms)) })])
  clearTimeout(timer)
}

/** /readyz turns 503, the listener closes, requests and active jobs get `graceMs`, then clients close. */
export async function drain(parts: DrainParts, graceMs = shutdownGraceMs()): Promise<void> {
  state.draining = true
  const deadline = Date.now() + graceMs
  parts.stop()
  const sweep = setInterval(() => parts.server.closeIdleConnections?.(), 250)
  const closed = new Promise<void>(resolve => { parts.server.close(() => resolve()) })
  // A waiting request may need this replica's worker, so it keeps taking jobs until none waits.
  while (parts.waiting() > 0 && Date.now() < deadline) await sleep(100)
  await within(Promise.all([closed, parts.closeWorker()]), deadline - Date.now())
  clearInterval(sweep)
  await within(parts.closeClients(), 3000)
}

/** SIGTERM or SIGINT drains once, then exits 0. */
export function shutdownOnSignals(parts: DrainParts) {
  let started = false
  const handle = (signal: string) => {
    if (started) return
    started = true
    console.log(`[ai-gateway] ${signal}: draining`)
    drain(parts)
      .catch(e => console.warn(`[ai-gateway] drain failed: ${(e as Error).message}`))
      .finally(() => process.exit(0))
  }
  process.on('SIGTERM', handle)
  process.on('SIGINT', handle)
}
