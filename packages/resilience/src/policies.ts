import type { BreakerPolicy } from './breaker'

export interface Policy {
  /** Per attempt. 0: the library adds no timeout (the call site has its own). */
  timeoutMs: number
  /** Extra attempts, for repeatable requests only. */
  retries: number
  retryBaseMs: number
  /** Also the longest Retry-After that is waited out. */
  retryMaxMs: number
  breaker: BreakerPolicy | false
  /** 0: no bulkhead (the client limits itself, or waiting must not be refused). */
  maxConcurrent: number
  maxQueue: number
  /** Longest wait for a slot. */
  queueMs: number
  /** Statuses that count against the breaker. 4xx and 429 never should: one store's bad key is not an outage. */
  fails: (status: number) => boolean
}

export const DEFAULT_POLICY: Policy = {
  timeoutMs: 15_000,
  retries: 1,
  retryBaseMs: 200,
  retryMaxMs: 2_000,
  breaker: { windowMs: 30_000, minRequests: 10, failures: 5, ratio: 0.5, openMs: 15_000 },
  maxConcurrent: 64,
  maxQueue: 256,
  queueMs: 10_000,
  fails: s => s >= 500 && s !== 501,
}

// The one table. A target "name:part" starts from "name" (then its own row, if any) and has its own breaker
// and bulkhead. Money, bookings, invoices and posts get 60 s, about where the edge gives up: cutting off a
// write that then succeeds invites doing it twice.
export const POLICIES: Record<string, Partial<Policy>> = {
  // Our own services.
  // Generous: neither call had a limit before, and a send cut off early may still go out.
  messaging: { timeoutMs: 60_000 },
  documents: { timeoutMs: 120_000 },
  voice: { timeoutMs: 25_000, retries: 0, maxConcurrent: 32 },
  // The AI clients time themselves (AI_GATEWAY_TIMEOUT_MS, AI_MEDIA_TIMEOUT_MS) and decide their own retries.
  // 503 is "no provider configured", not an outage.
  'ai-gateway': {
    timeoutMs: 0,
    retries: 0,
    queueMs: 60_000,
    breaker: { windowMs: 60_000, minRequests: 10, failures: 5, ratio: 0.5, openMs: 20_000 },
    fails: s => s === 500 || s === 502 || s === 504,
  },
  // Payments and couriers.
  razorpay: { timeoutMs: 60_000 },
  phonepe: { timeoutMs: 60_000 },
  delhivery: { timeoutMs: 20_000 },
  'delhivery:book': { timeoutMs: 60_000 },
  'delhivery:warehouse': { timeoutMs: 60_000 },
  gst: { timeoutMs: 60_000 },
  // Google and Meta.
  google: { timeoutMs: 20_000 },
  'google:sheets': { timeoutMs: 60_000 },
  'meta-graph': { timeoutMs: 20_000 },
  'meta-graph:social': { timeoutMs: 60_000 },
  'meta-graph:catalog': { timeoutMs: 60_000 },
  // Messaging providers. SES waits in nodemailer's own pool queue, so no timeout and no bulkhead here.
  ses: { timeoutMs: 0, retries: 0, maxConcurrent: 0 },
  'aws-whatsapp': { timeoutMs: 25_000, retries: 0 },
  'aws-sms': { timeoutMs: 25_000, retries: 0 },
  twilio: { timeoutMs: 35_000, retries: 0 },
  'twilio-content': { timeoutMs: 20_000 },
  fcm: { timeoutMs: 10_000, retries: 0, maxConcurrent: 0 },
  // Files fetched or stored.
  'media-fetch': { timeoutMs: 60_000, breaker: false },
  s3: { timeoutMs: 30_000, retries: 0 },
}

export type PolicyOverride = Partial<Policy>

const envName = (target: string) => target.toUpperCase().replace(/[^A-Z0-9]+/g, '_')

function num(name: string): number | undefined {
  const raw = process.env[name]?.trim()
  if (!raw) return undefined
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

function withEnv(p: Policy, prefix: string): Policy {
  const out = { ...p }
  const set = <K extends 'timeoutMs' | 'retries' | 'maxConcurrent' | 'maxQueue' | 'queueMs'>(key: K, suffix: string) => {
    const v = num(`${prefix}_${suffix}`)
    if (v !== undefined) out[key] = v
  }
  set('timeoutMs', 'TIMEOUT_MS')
  set('retries', 'RETRIES')
  set('maxConcurrent', 'MAX_CONCURRENT')
  set('maxQueue', 'MAX_QUEUE')
  set('queueMs', 'QUEUE_MS')
  if (process.env[`${prefix}_BREAKER`]?.trim() === 'off') out.breaker = false
  else if (out.breaker) {
    const b = { ...out.breaker }
    b.failures = num(`${prefix}_FAILURES`) ?? b.failures
    b.ratio = num(`${prefix}_RATIO`) ?? b.ratio
    b.minRequests = num(`${prefix}_MIN_REQUESTS`) ?? b.minRequests
    b.windowMs = num(`${prefix}_WINDOW_MS`) || b.windowMs
    b.openMs = num(`${prefix}_OPEN_MS`) ?? b.openMs
    out.breaker = b
  }
  return out
}

/** Defaults ← table ← call site ← env (RESILIENCE_<TARGET>_*), so ops can always override. */
export function policyFor(target: string, override: PolicyOverride = {}): Policy {
  const base = target.split(':')[0]
  const given = Object.fromEntries(Object.entries(override).filter(([k, v]) => k in DEFAULT_POLICY && v !== undefined))
  let p: Policy = { ...DEFAULT_POLICY, ...POLICIES[base], ...POLICIES[target], ...given }
  p = withEnv(p, `RESILIENCE_${envName(base)}`)
  return base === target ? p : withEnv(p, `RESILIENCE_${envName(target)}`)
}

/** RESILIENCE_DISABLED=1, or RESILIENCE_<TARGET>_DISABLED=1: the plain call, as before this library. */
export function isDisabled(target: string): boolean {
  const on = (name: string) => process.env[name]?.trim() === '1'
  const base = target.split(':')[0]
  return on('RESILIENCE_DISABLED') || on(`RESILIENCE_${envName(base)}_DISABLED`) || (base !== target && on(`RESILIENCE_${envName(target)}_DISABLED`))
}
