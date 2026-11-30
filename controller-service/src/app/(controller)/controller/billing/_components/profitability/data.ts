import 'server-only'
import { cache } from 'react'
import { usdInr } from '@jeffi/pricing'
import { controlPlanePool } from '@/lib/tenant-registry'
import { loadMessagePricing } from '@/lib/billing/message-pricing'
import { estimateFor } from '@/lib/shared/messaging/pricing'
import { DEFAULT_SETTINGS, getCatalog } from '@controller/lib/compute/catalog'
import { loadIncome, loadSpend, loadStoreOptions, loadStoreProfit, type SpendOptions } from '@controller/lib/overviews/profitability'
import { readStoreAiCosts } from '@controller/lib/overviews/profitability-store-ai'
import { listManualBills } from '@controller/lib/costs/manual'
import { billSources } from '@controller/lib/costs/sources'

// Per-request memo, so the KPI row and the cards share one run of each loader. `tenant` is '' for all stores
// (cache keys must be primitives).

const pricing = cache(async (): Promise<Pick<SpendOptions, 'margin' | 'messaging' | 'usdInr'>> => {
  const [margin, sheet] = await Promise.all([getCatalog().then(c => c.settings.margin, () => DEFAULT_SETTINGS.margin), loadMessagePricing().catch(() => null)])
  return {
    margin,
    messaging: sheet ? { marginPct: sheet.marginPct, sms: estimateFor('sms'), whatsapp: estimateFor('whatsapp'), email: estimateFor('email') } : undefined,
    usdInr: usdInr(),
  }
})

const storeAi = cache((from: string, to: string, tenant: string) => readStoreAiCosts(controlPlanePool(), { from, to }, { tenantId: tenant || null }))

export const getIncome = cache((from: string, to: string, tenant: string) => loadIncome(controlPlanePool(), { from, to }, tenant || null))

export const getSpend = cache(async (from: string, to: string, tenant: string) => {
  const [opts, ai] = await Promise.all([pricing(), storeAi(from, to, tenant)])
  return loadSpend(controlPlanePool(), { from, to }, { ...opts, tenantId: tenant || null, storeAi: ai })
})

export const getStoreProfit = cache(async (from: string, to: string) => loadStoreProfit(controlPlanePool(), { from, to }, await getSpend(from, to, '')))

export const getStoreOptions = cache(() => loadStoreOptions(controlPlanePool()))

/** Each bill source's state and the hand-entered bills overlapping the period. */
export const getBills = cache(async (from: string, to: string) => {
  const pool = controlPlanePool()
  const [sources, bills] = await Promise.all([billSources(pool), listManualBills(pool, { from, to })])
  return { sources, bills }
})
