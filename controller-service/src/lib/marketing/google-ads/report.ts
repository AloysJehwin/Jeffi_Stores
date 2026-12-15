import type { GoogleAdsClient } from '@/lib/google-ads/client'
import type { DateRange } from '@/lib/google-ads/queries'
import { liveCampaigns, liveKeywords, liveOverview, type ActionConversions, type LiveOverview } from '@/lib/google-ads/live-report'
import { ecomAdsClient } from './account'
import { listEcomChanges } from './change-log'

// The page's reports, read live from ecom's account (Explorer access allows a few thousand operations a day, so
// results are kept five minutes per tab and range; ?fresh=1 skips that).

export const ECOM_REPORT_TABS = ['overview', 'campaigns', 'keywords', 'changes'] as const
export type EcomReportTab = (typeof ECOM_REPORT_TABS)[number]

/** The conversion action counted as a sign-up (ecom-conversions.ts uploads it). */
export const SIGNUP_ACTION = 'ecom_signup'
export const PAID_ACTION = 'subscription_paid'

const TTL_MS = 5 * 60 * 1000
const MAX_ENTRIES = 50
const cache = new Map<string, { at: number; value: unknown }>()

const countOf = (list: ActionConversions[], name: string) => list.find(a => a.action === name)?.allConversions ?? 0

export interface EcomOverview extends LiveOverview {
  signups: number
  paid: number
  previousSignups: number
  costPerSignup: number | null
  previousCostPerSignup: number | null
}

export function withSignups(o: LiveOverview): EcomOverview {
  const signups = countOf(o.byAction, SIGNUP_ACTION)
  const previousSignups = countOf(o.previousByAction, SIGNUP_ACTION)
  return {
    ...o,
    signups,
    paid: countOf(o.byAction, PAID_ACTION),
    previousSignups,
    costPerSignup: signups > 0 ? o.kpis.cost / signups : null,
    previousCostPerSignup: previousSignups > 0 ? o.previousKpis.cost / previousSignups : null,
  }
}

async function load(tab: EcomReportTab, ads: GoogleAdsClient, range: DateRange): Promise<unknown> {
  switch (tab) {
    case 'overview':
      return withSignups(await liveOverview(ads, range))
    case 'campaigns':
      return (await liveCampaigns(ads, range)).map(c => ({
        ...c,
        signups: c.actions[SIGNUP_ACTION] ?? 0,
        costPerSignup: c.actions[SIGNUP_ACTION] ? c.cost / c.actions[SIGNUP_ACTION] : null,
      }))
    case 'keywords':
      return liveKeywords(ads, range)
    case 'changes':
      return listEcomChanges(100)
  }
}

export async function loadEcomReport(
  tab: EcomReportTab,
  range: DateRange,
  opts: { fresh?: boolean; client?: GoogleAdsClient; now?: number } = {}
): Promise<unknown> {
  if (tab === 'changes') return listEcomChanges(100)
  const ads = opts.client ?? (await ecomAdsClient()).ads
  const key = `${ads.customerId}:${tab}:${range.from}:${range.to}`
  const now = opts.now ?? Date.now()
  const hit = cache.get(key)
  if (!opts.fresh && hit && now - hit.at < TTL_MS) return hit.value
  const value = await load(tab, ads, range)
  cache.set(key, { at: now, value })
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!)
  return value
}

export function clearEcomReportCache(): void {
  cache.clear()
}
