import type { Pool } from 'pg'

// Real bills (platform_costs). Each source has a fetcher: it reads the provider's billing API for a range of UTC days
// and returns rows; lib/costs/sync.ts replaces the source's rows for those days.

export type CostSource = 'aws' | 'azure' | 'gcp' | 'anthropic' | 'twilio' | 'razorpay'
/** credits: a credit or refund applied to a bill (amount negative); counted apart from spend. */
export type CostCategory = 'ai' | 'cloud' | 'messaging' | 'domains' | 'fees' | 'other' | 'credits'

export const COST_SOURCES: CostSource[] = ['aws', 'azure', 'gcp', 'anthropic', 'twilio', 'razorpay']
export const COST_CATEGORIES: CostCategory[] = ['ai', 'cloud', 'messaging', 'domains', 'fees', 'other', 'credits']

export interface CostRow {
  /** Who billed it: aws, azure, anthropic, google, twilio, razorpay, ... */
  provider: string
  /** The billed line: an AWS / Azure service name, a model, "top-up fee". */
  service: string
  category: CostCategory
  /** The store it was for, when the bill says (an AWS tenant tag, a Razorpay payment). */
  tenantId?: string | null
  /** UTC day, YYYY-MM-DD. */
  day: string
  /** In `currency`; negative for a credit or refund line. */
  amount: number
  /** ISO 4217, upper case (USD, INR). */
  currency: string
  ref?: string
  note?: string
}

export interface FetchRange {
  /** First UTC day, YYYY-MM-DD (inclusive). */
  from: string
  /** Last UTC day, YYYY-MM-DD (inclusive). */
  to: string
}

export interface FetchContext {
  /** The control-plane pool, to map tags and payments to stores. */
  pool: Pool
}

export interface SourceStatus {
  configured: boolean
  /** Settings still missing (env names). */
  missing: string[]
  /** How it signs in / what it reads, shown on the Bills card. */
  notes: string[]
  /** What setting it up takes, shown while it isn't configured. */
  setup: string[]
  /** Set up to sign in with the controller pod's identity, which this process doesn't have (a laptop): it syncs in
   *  production only, so the sync skips it here. AWS must: a second machine calling Cost Explorer would count against its
   *  own database's daily cap, not production's. */
  podOnly?: boolean
}

export interface CostFetcher {
  source: CostSource
  label: string
  /** What it bills for, one line. */
  covers: string
  status(): SourceStatus
  /** Rows for every UTC day in `range`; throws on a provider error. */
  fetch(range: FetchRange, ctx: FetchContext): Promise<CostRow[]>
}

/** Settings still missing from the environment. */
export const missingEnv = (...names: string[]) => names.filter(n => !process.env[n]?.trim())
export const env = (name: string, fallback = '') => process.env[name]?.trim() || fallback

/** Every UTC day from `from` to `to`, inclusive. */
export function eachDay(range: FetchRange): string[] {
  const out: string[] = []
  for (let t = Date.parse(`${range.from}T00:00:00Z`); t <= Date.parse(`${range.to}T00:00:00Z`); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10))
  return out
}

/** The day after `day` (exclusive range ends). */
export const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

/** Splits a range into chunks of at most `days` days (APIs that cap a request's span). */
export function chunkRange(range: FetchRange, days: number): FetchRange[] {
  const all = eachDay(range)
  const out: FetchRange[] = []
  for (let i = 0; i < all.length; i += days) out.push({ from: all[i], to: all[Math.min(i + days, all.length) - 1] })
  return out
}
