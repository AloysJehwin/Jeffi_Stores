import type { MarketplaceCreds } from '@/lib/integrations/resolve'
import { queryMany } from '@/lib/shared/db'
import { loadProductGate } from '@/lib/channels/product-choice'
import type { Finding } from '@/lib/channels/alerts-engine'
import { loadSellableUnits } from '../catalog-load'
import type { EbayAdapter } from './adapter'
import { ebayFindings } from './alerts'
import type { EbayClient } from './client'
import { parseSites, siteById } from './config'
import { limitLeft } from './limits'
import { parsePriceRules } from './pricing'
import { ebayRateSource, type RateSource } from './rates'
import { failedReturnPolls, lastSent, listedTotals, offeredProductIds, recordSent, skuRows, typedPrices } from './store'
import { planPriceStock, sendPriceStock } from './sync'

// eBay's own step at the end of the shared sync (orders, payouts and stock run there): each site gets the prices that
// differ from what eBay last took, so they follow the day's rate and the store's price; then eBay's alerts (the sign-in
// that ends, the selling limit).

export interface SiteRun {
  site: string
  sent: number
  refused: { ebaySku: string; error: string }[]
  held: { ourSku: string; reason: string }[]
}

export async function runPriceStock(client: EbayClient, creds: Pick<MarketplaceCreds, 'fields'>, storeCurrency: string, rateSource: RateSource = ebayRateSource(creds.fields)): Promise<SiteRun[]> {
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
      pricesOnly: true,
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

export async function ebayAfterSync(a: Pick<EbayAdapter, 'client' | 'limits'>, creds: Pick<MarketplaceCreds, 'fields'>, storeCurrency: string): Promise<{ counts: Record<string, number>; findings: Finding[] }> {
  const sites = await runPriceStock(a.client, creds, storeCurrency)
  const counts = {
    prices_sent: sites.reduce((t, s) => t + s.sent, 0),
    prices_refused: sites.reduce((t, s) => t + s.refused.length, 0),
    prices_held: sites.reduce((t, s) => t + s.held.length, 0),
  }
  const { limit } = await a.limits().catch(() => ({ limit: null }))
  let left = null
  if (limit) {
    const totals = await listedTotals()
    // The limit is in one currency: only sites selling in it count towards its amount.
    const amount = totals.filter(t => siteById(t.site)?.currency === limit.currency).reduce((n, t) => n + t.amount, 0)
    left = limitLeft(limit, { quantity: totals.reduce((n, t) => n + t.quantity, 0), amount })
  }
  return { counts, findings: [...ebayFindings({ fields: creds.fields, limit, left }), ...(await waitingForRate()), ...returnPollFindings(await failedReturnPolls())] }
}

/** A site whose returns could not be read: returns there may wait unseen. */
export function returnPollFindings(failed: Record<string, string>): Finding[] {
  return Object.entries(failed).map(([site, why]) => ({
    rule: 'ebay_returns_poll',
    key: `ebay_returns_poll:${site}`,
    severity: 'warning' as const,
    title: `eBay returns on ${siteById(site)?.name ?? site} could not be read`,
    message: `The last sync could not read returns there (${why}). New returns may wait unseen until it works again; check them in eBay's Seller Hub meanwhile.`,
  }))
}

/** Orders kept for want of a rate: one alert per currency, until a rate is typed or the day's rate arrives. */
async function waitingForRate(): Promise<Finding[]> {
  const rows = await queryMany<{ currency: string; n: number }>(
    `SELECT substring(last_error from 'from ([A-Z]{3}) to') AS currency, count(*)::int AS n FROM marketplace_webhook_events
      WHERE channel = 'ebay' AND status = 'pending' AND last_error LIKE 'There is no exchange rate from %' GROUP BY 1`
  )
  return rows.filter(r => r.currency).map(r => ({
    rule: 'ebay_no_rate',
    key: `ebay_no_rate:${r.currency}`,
    severity: 'warning' as const,
    title: `eBay orders in ${r.currency} wait for an exchange rate`,
    message: `${r.n} eBay order${r.n === 1 ? '' : 's'} in ${r.currency} ${r.n === 1 ? 'is' : 'are'} kept until there is a rate. Type a rate for ${r.currency} in the eBay settings; ${r.n === 1 ? 'it is' : 'they are'} read again with the next sync.`,
  }))
}
