import type { MarketplaceCreds } from '@/lib/integrations/resolve'
import { loadProductGate } from '@/lib/channels/product-choice'
import { loadSellableUnits } from '../catalog-load'
import { processEvents, recordEvents } from '../ingest'
import type { EbayClient } from './client'
import { parseSites } from './config'
import { pollEbayOrders } from './orders'
import { parsePriceRules } from './pricing'
import { defaultRateSource, type RateSource } from './rates'
import { lastSent, offeredProductIds, ordersSince, recordSent, setOrdersSince, skuRows, typedPrices } from './store'
import { planPriceStock, sendPriceStock } from './sync'

// eBay's run every 10 minutes: orders changed since the last run come in and are worked through, then each site gets the
// price and stock that differ from what eBay last took. A sale moves stock, so the next run sends it; prices follow the
// day's rate. A notice only makes an order come sooner.

const DAY = 86_400_000
const FIRST_LOOK_DAYS = 30
// eBay's last-modified times can trail a few minutes behind.
const OVERLAP_MS = 5 * 60_000
const PROCESS_BUDGET_MS = 20_000

export async function pollOrders(client: EbayClient, now = new Date()): Promise<{ received: number; duplicates: number; processed: number }> {
  const since = (await ordersSince()) ?? new Date(now.getTime() - FIRST_LOOK_DAYS * DAY)
  const events = await pollEbayOrders(client, since)
  const stored = events.length ? await recordEvents('ebay', events, 'poll') : { ids: [], duplicates: 0 }
  const { processed } = stored.ids.length ? await processEvents(stored.ids, PROCESS_BUDGET_MS) : { processed: 0 }
  await setOrdersSince(new Date(now.getTime() - OVERLAP_MS))
  return { received: events.length, duplicates: stored.duplicates, processed }
}

export interface SiteRun {
  site: string
  sent: number
  refused: { ebaySku: string; error: string }[]
  held: { ourSku: string; reason: string }[]
}

export async function runPriceStock(client: EbayClient, creds: Pick<MarketplaceCreds, 'fields'>, storeCurrency: string, rateSource: RateSource = defaultRateSource): Promise<SiteRun[]> {
  const productIds = await offeredProductIds()
  if (!productIds.length) return []
  const [units, gate, rows] = await Promise.all([loadSellableUnits('ebay', { productIds, images: false }), loadProductGate('ebay', productIds), skuRows()])
  const rules = parsePriceRules(creds.fields.price_rules)
  const out: SiteRun[] = []
  for (const site of parseSites(creds.fields.sites)) {
    const rate = await rateSource(site.currency, storeCurrency).catch(() => null)
    const plan = planPriceStock({
      units,
      rows,
      site: site.id,
      currency: site.currency,
      rate,
      rule: rules[site.id],
      typed: await typedPrices(site.id),
      gate: gate.allows,
      lastSent: await lastSent(site.id),
    })
    const results = await sendPriceStock(client, plan.rows, recordSent)
    out.push({
      site: site.id,
      sent: results.filter(r => r.ok).length,
      refused: results.filter(r => !r.ok).map(r => ({ ebaySku: r.ebaySku, error: r.error ?? '' })),
      held: plan.held,
    })
  }
  return out
}
