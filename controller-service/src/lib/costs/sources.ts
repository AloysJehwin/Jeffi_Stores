import type { Pool } from 'pg'
import { anthropicFetcher } from './anthropic'
import { awsDailyCallLimit, callsToday } from './budget'
import { awsFetcher } from './aws'
import { azureFetcher } from './azure'
import { gcpFetcher } from './gcp'
import { syncRows, type SyncRow } from './manual'
import { razorpayFetcher } from './razorpay'
import { twilioFetcher } from './twilio'
import type { CostFetcher, CostSource, SourceStatus } from './types'

export const COST_FETCHERS: CostFetcher[] = [awsFetcher, azureFetcher, gcpFetcher, anthropicFetcher, twilioFetcher, razorpayFetcher]

export const fetcherFor = (source: string) => COST_FETCHERS.find(f => f.source === source) ?? null

export interface BillSource extends SourceStatus {
  source: CostSource
  label: string
  covers: string
  sync: SyncRow | null
  /** Billed API calls today against the daily cap (AWS Cost Explorer only). */
  calls?: { today: number; limit: number }
}

/** Every bill source: whether it's set up, what it needs, and its last sync. */
export async function billSources(pool: Pick<Pool, 'query'>, fetchers: CostFetcher[] = COST_FETCHERS): Promise<BillSource[]> {
  const [syncs, awsCalls] = await Promise.all([syncRows(pool).catch(() => [] as SyncRow[]), callsToday(pool, 'aws').catch(() => 0)])
  return fetchers.map(f => ({
    source: f.source,
    label: f.label,
    covers: f.covers,
    ...f.status(),
    sync: syncs.find(s => s.source === f.source) ?? null,
    ...(f.source === 'aws' ? { calls: { today: awsCalls, limit: awsDailyCallLimit() } } : {}),
  }))
}
