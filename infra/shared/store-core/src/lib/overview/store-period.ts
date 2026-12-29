// The period of an admin request by the store's own day and financial year (server side; pages use the kit's usePeriod).
import { getStoreRegion } from '@/lib/region/store-region-server'
import { istToday, parsePeriod, type Period, type PeriodPreset } from './period'

/** `parsePeriod` of ?from&to for the store asking, else its `fallback` preset (30 days when not given). */
export async function storePeriod(from: string | null | undefined, to: string | null | undefined, fallback?: PeriodPreset): Promise<Period> {
  const { isIndia, timeZone, fyStartMonth } = await getStoreRegion()
  if (isIndia) return fallback ? parsePeriod(from, to, undefined, fallback) : parsePeriod(from, to)
  return parsePeriod(from, to, istToday(new Date(), timeZone), fallback, fyStartMonth)
}
