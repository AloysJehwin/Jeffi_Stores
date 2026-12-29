/**
 * One process, one drain: the state readiness reports and shutdown acts on, shared by the Next apps and the
 * Node services. It lives on globalThis so the plain-JS Next entry (infra/deploy/next-cluster-server.js) and the
 * bundled routes see the same one: keep the shape in step. No Node APIs here (instrumentation compiles it
 * for the edge runtime too).
 */
type Hook = () => unknown

export interface Lifecycle {
  draining: boolean
  /** Run as the drain starts: stop taking new work. */
  stop: Hook[]
  /** Run once requests and jobs have finished: close pools and clients. */
  close: Hook[]
  /** Jobs running now, and whether a consumer reports them at all (trackWork). */
  work: number
  tracked: boolean
  /** A signal handler is installed: whoever comes second leaves it to the first. */
  handled?: boolean
}

const KEY = Symbol.for('jeffi.lifecycle')
const STOP_MS = 1000
const CLOSE_MS = 3000
const SETTLE_MS = 500

export function lifecycle(): Lifecycle {
  const g = globalThis as unknown as Record<symbol, Lifecycle | undefined>
  return (g[KEY] ??= { draining: false, stop: [], close: [], work: 0, tracked: false })
}

export const isDraining = () => lifecycle().draining
export const onStop = (fn: Hook) => { lifecycle().stop.push(fn) }
export const onClose = (fn: Hook) => { lifecycle().close.push(fn) }

/** Wrap a queue handler so the drain waits for the jobs it is running, not only for HTTP requests. */
export function trackWork<A extends unknown[], R>(fn: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  lifecycle().tracked = true
  return async (...args: A) => {
    const s = lifecycle()
    s.work++
    try { return await fn(...args) } finally { s.work-- }
  }
}

/** Run `stop` as the drain starts and have the drain wait, within its grace period, until it resolves. */
export function onStopAndWait(stop: () => Promise<unknown>) {
  const s = lifecycle()
  s.tracked = true
  // Not returned from the hook: stop hooks get a second, what is still running gets the grace period.
  onStop(() => {
    s.work++
    void (async () => stop())().catch(() => {}).finally(() => { s.work-- })
  })
}

export function shutdownGraceMs(): number {
  const raw = process.env.SHUTDOWN_GRACE_MS
  const n = Number(raw)
  return raw && Number.isFinite(n) && n >= 0 ? n : 20_000
}

const sleep = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms) })

// True when `p` settles inside `ms`.
async function within(p: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      p.then(() => true, () => true),
      new Promise<boolean>(resolve => { timer = setTimeout(resolve, Math.max(0, ms), false) }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

const runHooks = (hooks: Hook[], ms: number) => within(Promise.allSettled(hooks.map(async h => h())), ms)

// No job for SETTLE_MS, which covers a claim still on its way to its handler and a job's last writes.
async function quiet(s: Lifecycle, left: () => number) {
  let since = Date.now()
  while (left() > 0) {
    if (s.work > 0) since = Date.now()
    else if (Date.now() - since >= SETTLE_MS) return true
    await sleep(50)
  }
  return s.work === 0
}

/**
 * Readiness goes 503 at once and new work stops; `close` (the HTTP server) and running jobs get up to
 * SHUTDOWN_GRACE_MS; then pools and clients close. Resolves true when everything finished in time.
 */
export async function drain(opts: { close?: () => unknown; graceMs?: number } = {}): Promise<boolean> {
  const s = lifecycle()
  s.draining = true
  const deadline = Date.now() + (opts.graceMs ?? shutdownGraceMs())
  const left = () => deadline - Date.now()
  await runHooks(s.stop.splice(0), STOP_MS)
  const closed = await within((async () => opts.close?.())(), left())
  const idle = !s.tracked || (await quiet(s, left))
  await runHooks(s.close.splice(0), CLOSE_MS)
  return closed && idle
}
