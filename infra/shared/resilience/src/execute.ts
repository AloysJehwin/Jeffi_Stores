import { CircuitBreaker, type Outcome } from './breaker'
import { Bulkhead } from './bulkhead'
import { ResilienceRejectedError, timeoutError, type RejectReason } from './errors'
import { emit, resetEvents } from './events'
import { isDisabled, policyFor, type Policy, type PolicyOverride } from './policies'
import { backoffMs, isRepeatable, retryAfterMs, RETRY_STATUSES } from './retry'

export interface CallOptions<T> extends PolicyOverride {
  /** Marks a write as safe to send again (it carries a key the server dedupes on), or a read as not. */
  idempotent?: boolean
  /** Answers instead of the error, after retries. */
  fallback?: (error: unknown) => T | Promise<T>
}

export interface ExecuteOptions<T> extends CallOptions<T> {
  signal?: AbortSignal
  /** Whether a thrown error counts against the dependency. Default: network failures, timeouts, 5xx. */
  isFailure?: (error: unknown) => boolean
}

export interface FetchOptions extends CallOptions<Response> {
  /** 'headers': the timeout ends when the response starts, for streams. Default: it covers the body too. */
  timeoutScope?: 'total' | 'headers'
  /** The signal in `init` is the call site's own timer: aborting it is the dependency's failure. */
  signalIsTimeout?: boolean
}

interface Attempt<T> {
  value?: T
  failed?: { error: unknown }
  ok: Outcome
  status?: number
  retry: boolean
  retryAfter?: number | null
  discard?: () => void
}

const breakers = new Map<string, CircuitBreaker>()
const bulkheads = new Map<string, Bulkhead>()

const breakerFor = (target: string) => {
  let b = breakers.get(target)
  if (!b) breakers.set(target, (b = new CircuitBreaker((from, to) => emit({ kind: 'state_change', target, from, to }))))
  return b
}
const bulkheadFor = (target: string) => {
  let b = bulkheads.get(target)
  if (!b) bulkheads.set(target, (b = new Bulkhead(target)))
  return b
}

function reject(target: string, reason: RejectReason, waitMs = 0): never {
  emit({ kind: 'reject', target, reason })
  throw new ResilienceRejectedError(target, reason, waitMs)
}

const sleep = (ms: number, signal?: AbortSignal | null) =>
  new Promise<void>(resolve => {
    const done = () => {
      clearTimeout(t)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    const t = setTimeout(done, ms)
    signal?.addEventListener('abort', done, { once: true })
  })

function settle<T>(r: Attempt<T>): T {
  if (r.failed) throw r.failed.error
  return r.value as T
}

async function run<T>(target: string, p: Policy, signal: AbortSignal | null | undefined, repeatable: boolean, once: () => Promise<Attempt<T>>): Promise<T> {
  const breaker = p.breaker ? breakerFor(target) : null
  // A probe that never reports is given up on after this long.
  const lease = (p.breaker ? p.breaker.openMs : 0) + p.timeoutMs + 5_000
  if (breaker && p.breaker) {
    const wait = breaker.waitMs(p.breaker, lease)
    if (wait > 0) reject(target, 'circuit_open', wait)
  }
  let release: (() => void) | null = null
  if (p.maxConcurrent > 0) {
    const bulkhead = bulkheadFor(target)
    release = bulkhead.tryAcquire(p.maxConcurrent) ?? (await bulkhead.wait(p.maxQueue, p.queueMs, signal).catch(e => {
      if (e instanceof ResilienceRejectedError) emit({ kind: 'reject', target, reason: e.reason })
      throw e
    }))
  }
  try {
    let last: Attempt<T> | null = null
    for (let attempt = 0; ; attempt++) {
      const ticket = breaker && p.breaker ? breaker.acquire(p.breaker, lease) : null
      if (breaker && p.breaker && !ticket) {
        // It opened between attempts: answer with what the dependency last said.
        if (last) return settle(last)
        reject(target, 'circuit_open', breaker.waitMs(p.breaker, lease))
      }
      last?.discard?.()
      const started = Date.now()
      const r = await once()
      if (breaker && ticket && p.breaker) breaker.report(ticket, r.ok, p.breaker)
      emit({
        kind: 'call',
        target,
        ok: r.ok === true,
        durationMs: Date.now() - started,
        ...(r.status ? { status: r.status } : {}),
        ...(r.failed ? { error: (r.failed.error as Error)?.name ?? 'error' } : {}),
      })
      if (!r.retry || !repeatable || attempt >= p.retries || signal?.aborted) return settle(r)
      const delay = r.retryAfter ?? backoffMs(attempt, p.retryBaseMs, p.retryMaxMs)
      if (delay > p.retryMaxMs) return settle(r)
      emit({ kind: 'retry', target, attempt: attempt + 1, delayMs: delay, reason: r.status ? `http_${r.status}` : 'network' })
      await sleep(delay, signal)
      if (signal?.aborted) return settle(r)
      last = r
    }
  } finally {
    release?.()
  }
}

function deadline(ms: number, clearable: boolean): { signal: AbortSignal; clear: () => void } {
  if (!clearable && typeof AbortSignal.timeout === 'function') return { signal: AbortSignal.timeout(ms), clear: () => {} }
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(timeoutError(`The operation timed out after ${ms}ms`)), ms)
  ;(t as { unref?: () => void }).unref?.()
  return { signal: ctrl.signal, clear: () => clearTimeout(t) }
}

function combine(a: AbortSignal | null | undefined, b: AbortSignal | undefined): AbortSignal | undefined {
  if (!a) return b
  if (!b) return a
  const any = (AbortSignal as { any?: (s: AbortSignal[]) => AbortSignal }).any
  if (any) {
    try {
      return any.call(AbortSignal, [a, b])
    } catch {}
  }
  const ctrl = new AbortController()
  for (const s of [a, b]) {
    if (s.aborted) ctrl.abort(s.reason)
    else s.addEventListener('abort', () => ctrl.abort(s.reason), { once: true })
  }
  return ctrl.signal
}

const isTimeoutAbort = (s: AbortSignal | null | undefined) => !!s?.aborted && (s.reason as { name?: string } | undefined)?.name === 'TimeoutError'

/** Whose abort was it: ours or a caller's own timer (the dependency was slow), or a caller giving up. */
function abortKind(caller: AbortSignal | null | undefined, ours: AbortSignal | undefined): 'timeout' | 'cancelled' | null {
  if (caller?.aborted) return isTimeoutAbort(caller) ? 'timeout' : 'cancelled'
  return ours?.aborted ? 'timeout' : null
}

/** fetch with this target's timeout, retries, breaker and bulkhead. A response of any status is returned. */
export function resilientFetch(target: string, url: string | URL | Request, init?: RequestInit, opts: FetchOptions = {}): Promise<Response> {
  if (isDisabled(target)) return init === undefined ? fetch(url) : fetch(url, init)
  const p = policyFor(target, opts)
  const base: RequestInit = init ?? {}
  const once = async (): Promise<Attempt<Response>> => {
    const timer = p.timeoutMs > 0 ? deadline(p.timeoutMs, opts.timeoutScope === 'headers') : null
    const signal = combine(base.signal, timer?.signal)
    try {
      const res = await fetch(url, signal ? { ...base, signal } : base)
      if (opts.timeoutScope === 'headers') timer?.clear()
      const status = res?.status
      return {
        value: res,
        status,
        ok: !p.fails(status),
        retry: RETRY_STATUSES.has(status),
        retryAfter: RETRY_STATUSES.has(status) ? retryAfterMs(res.headers?.get?.('retry-after')) : null,
        discard: () => void res.body?.cancel?.().catch(() => {}),
      }
    } catch (error) {
      timer?.clear()
      const aborted = opts.signalIsTimeout && base.signal?.aborted ? 'timeout' : abortKind(base.signal, timer?.signal)
      if (aborted === 'timeout') emit({ kind: 'timeout', target, timeoutMs: p.timeoutMs })
      return { failed: { error }, ok: aborted === 'cancelled' ? null : false, retry: !aborted }
    }
  }
  const result = run(target, p, base.signal, isRepeatable(base, opts.idempotent), once)
  return opts.fallback ? result.catch(opts.fallback) : result
}

const NETWORK_CODE = /^(E(CONN|HOST|NET|TIMEDOUT|NOTFOUND|AI_AGAIN|PIPE|SOCKET|DNS)|UND_ERR)/

export function errorStatus(e: unknown): number | undefined {
  const x = e as { status?: unknown; statusCode?: unknown; $metadata?: { httpStatusCode?: unknown }; response?: { status?: unknown } } | null
  const s = x?.$metadata?.httpStatusCode ?? x?.statusCode ?? x?.status ?? x?.response?.status
  return typeof s === 'number' ? s : undefined
}

/** Unreachable, cut off or too slow, as opposed to an answer saying no or a bug of ours. */
export function isNetworkError(e: unknown): boolean {
  const x = e as { name?: string; code?: unknown; cause?: { code?: unknown }; message?: string } | null
  const code = x?.cause?.code ?? x?.code
  if (x?.name === 'TimeoutError' || (typeof code === 'string' && NETWORK_CODE.test(code))) return true
  return e instanceof TypeError && /fetch failed/i.test(e.message)
}

export const defaultIsFailure = (e: unknown): boolean => {
  const status = errorStatus(e)
  return status === undefined ? isNetworkError(e) : status >= 500
}

function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason)
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
    Promise.resolve(work).then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

/** The same guards around anything that is not a fetch (an SDK call). `fn` should pass the signal on if it can.
 *  Retried only when `idempotent` is true. */
export function execute<T>(target: string, fn: (signal?: AbortSignal) => Promise<T>, opts: ExecuteOptions<T> = {}): Promise<T> {
  if (isDisabled(target)) return fn(opts.signal)
  const p = policyFor(target, opts)
  const once = async (): Promise<Attempt<T>> => {
    const timer = p.timeoutMs > 0 ? deadline(p.timeoutMs, true) : null
    const signal = combine(opts.signal, timer?.signal)
    try {
      const value = await (signal ? abortable(fn(signal), signal) : fn())
      return { value, ok: true, retry: false }
    } catch (error) {
      const aborted = abortKind(opts.signal, timer?.signal)
      if (aborted === 'timeout') emit({ kind: 'timeout', target, timeoutMs: p.timeoutMs })
      const failed = aborted === 'timeout' || (opts.isFailure ?? defaultIsFailure)(error)
      return { failed: { error }, status: errorStatus(error), ok: aborted === 'cancelled' ? null : !failed, retry: !aborted && failed }
    } finally {
      timer?.clear()
    }
  }
  const result = run(target, p, opts.signal, opts.idempotent === true, once)
  return opts.fallback ? result.catch(opts.fallback) : result
}

/** Breaker and bulkhead state per target, for a status page or metrics. */
export function resilienceSnapshot() {
  const targets = new Set([...breakers.keys(), ...bulkheads.keys()])
  return [...targets].map(target => ({
    target,
    state: breakers.get(target)?.state ?? 'closed',
    active: bulkheads.get(target)?.active ?? 0,
    queued: bulkheads.get(target)?.queued ?? 0,
  }))
}

/** Test hook: forget every breaker, bulkhead and observer. */
export function resetResilience(): void {
  breakers.clear()
  bulkheads.clear()
  resetEvents()
}
