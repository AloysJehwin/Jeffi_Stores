import 'server-only'
import { cache } from 'react'
import { usdInr } from '@jeffi/pricing'
import { controlPlanePool } from '@/lib/tenant-registry'
import { loadMargins } from '@/lib/billing/margins'
import { loadMessagePricing } from '@/lib/billing/message-pricing'
import { costFor } from '@/lib/shared/messaging/pricing'
import { DEFAULT_SETTINGS, getCatalog } from '@controller/lib/compute/catalog'
import { loadTenantSpend, type TenantSpendOptions } from '@controller/lib/overviews/tenant-spend'
import { EMPTY_STORE_SPEND, readStoreSpend } from '@controller/lib/overviews/tenant-spend-stores'

// Per-request memo: one run of the Spend loader per period, the same margins and prices as Profitability.

const options = cache(async (): Promise<TenantSpendOptions> => {
  const [margin, sheet, margins] = await Promise.all([
    getCatalog().then(c => c.settings.margin, () => DEFAULT_SETTINGS.margin),
    loadMessagePricing().catch(() => null),
    loadMargins().catch(() => null),
  ])
  return {
    margin,
    messaging: sheet ? { marginPct: sheet.marginPct, sms: costFor('sms'), whatsapp: costFor('whatsapp'), email: costFor('email') } : undefined,
    usdInr: usdInr(),
    shippingPct: margins?.shipping,
  }
})

export const getTenantSpend = cache(async (from: string, to: string) => {
  const pool = controlPlanePool()
  const [opts, stores] = await Promise.all([options(), readStoreSpend(pool, { from, to }).catch(() => EMPTY_STORE_SPEND)])
  return loadTenantSpend(pool, { from, to }, { ...opts, stores })
})
