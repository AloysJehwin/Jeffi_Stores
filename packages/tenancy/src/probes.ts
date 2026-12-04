import { lifecycle } from './lifecycle'

/**
 * Readiness checks shared by the Next apps and the Node services. A check runs under READY_CHECK_TIMEOUT_MS
 * (1s), its result is held for READY_CACHE_MS (2s) so probes don't hammer the database, one call is in flight
 * at a time, and a failure is reported as a code, never the message: that can carry hosts and users.
 */
export interface ProbeResult { ok: boolean; detail: string }
export type Probe = () => Promise<ProbeResult>
export interface Readiness {
  status: 200 | 503
  body: { status: 'ready' | 'not_ready' | 'draining'; checks: Record<string, string> }
}

// A call that never settles is replaced after this long, so one dead socket can't hold a check red.
const STUCK_MS = 30_000
const TIMEOUT = Symbol('timeout')
const resets: (() => void)[] = []

function setting(name: string, fallback: number) {
  const raw = process.env[name]
  const n = Number(raw)
  return raw && Number.isFinite(n) && n >= 0 ? n : fallback
}

/** ECONNREFUSED, 28P01 and the like; anything else is just 'error'. */
export function failureCode(e: unknown): string {
  const code = (e as { code?: unknown } | null | undefined)?.code
  return typeof code === 'string' && /^[A-Z0-9_]{2,40}$/.test(code) ? code : 'error'
}

const scrub = (s: string) => s.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '<url>')

/** Create once per check, at module level. `run` resolves to the status to report ('ok' unless a string). */
export function probe(name: string, run: () => unknown): Probe {
  let cached: (ProbeResult & { at: number }) | undefined
  let call: { at: number; value: Promise<unknown> } | undefined
  let logged = ''
  resets.push(() => { cached = undefined; call = undefined; logged = '' })

  function start() {
    const mine = { at: Date.now(), value: (async () => run())() }
    const done = () => { if (call === mine) call = undefined }
    mine.value.then(done, done)
    return (call = mine)
  }

  return async () => {
    if (cached && Date.now() - cached.at < setting('READY_CACHE_MS', 2000)) return { ok: cached.ok, detail: cached.detail }
    const { value } = call && Date.now() - call.at < STUCK_MS ? call : start()
    let timer: ReturnType<typeof setTimeout> | undefined
    let result: ProbeResult
    try {
      const out = await Promise.race([
        value,
        new Promise((_, reject) => { timer = setTimeout(reject, setting('READY_CHECK_TIMEOUT_MS', 1000), TIMEOUT) }),
      ])
      result = { ok: true, detail: typeof out === 'string' ? out : 'ok' }
      logged = ''
    } catch (e) {
      result = { ok: false, detail: e === TIMEOUT ? 'timeout' : failureCode(e) }
      // The message is logged once per kind of failure, with any connection string cut out.
      if (logged !== result.detail) {
        logged = result.detail
        console.warn(`[ready] ${name}: ${e === TIMEOUT ? 'timeout' : scrub(String((e as Error)?.message || e))}`)
      }
    } finally {
      clearTimeout(timer)
    }
    cached = { ...result, at: Date.now() }
    return result
  }
}

/** For tests: forget cached and in-flight results. */
export const resetProbes = () => { for (const reset of resets) reset() }

// A check named `redis` is reported but only counts with READY_REQUIRE_REDIS=1: Redis holds short-lived keys,
// and one outage would otherwise take every pod out of service at once.
const counts = (name: string) => name !== 'redis' || /^(1|true)$/i.test(process.env.READY_REQUIRE_REDIS || '')

/** 503 while draining (without touching anything), else when a check that counts fails. */
export async function readiness(probes: Record<string, Probe>): Promise<Readiness> {
  if (lifecycle().draining) return { status: 503, body: { status: 'draining', checks: {} } }
  const checks: Record<string, string> = {}
  let ok = true
  await Promise.all(Object.entries(probes).map(async ([name, check]) => {
    const r = await check()
    checks[name] = r.ok ? r.detail : `${counts(name) ? 'fail' : 'degraded'}: ${r.detail}`
    if (!r.ok && counts(name)) ok = false
  }))
  return { status: ok ? 200 : 503, body: { status: ok ? 'ready' : 'not_ready', checks } }
}

/** SELECT 1. A pool with every connection in use counts as answering (as store-core's pingDb does). */
export async function pingPool(pool: { query: (sql: string) => unknown; totalCount?: number; idleCount?: number }) {
  if ((pool.totalCount ?? 0) > 0 && pool.idleCount === 0) return 'busy'
  await pool.query('SELECT 1')
  return 'ok'
}

/** PING an ioredis client; the in-memory stand-in without one is fine. */
export async function pingRedis(client: { ping?: () => unknown }) {
  if (typeof client.ping !== 'function') return 'ok (no ping; in-memory)'
  const pong = await client.ping()
  return pong === 'PONG' || pong === true ? 'ok' : `unexpected: ${pong}`
}
