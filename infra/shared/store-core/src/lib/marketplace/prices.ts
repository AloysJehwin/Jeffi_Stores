import { query, queryMany } from '@/lib/shared/db'
import { unitListedSql } from '@/lib/channels/product-choice'
import { withChannelLock, type RunResult } from '@/lib/channels/sync-run'
import { IntegrationNotConnectedError, MARKETPLACE_PROVIDER, resolveMarketplaceCreds } from '@/lib/integrations/resolve'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { getCurrentTenantId } from '@/lib/tenancy/tenant-context'
import type { MarketplaceAdapter, PriceUpdate } from './adapter'
import { resolveEndpoints } from './endpoints'
import { chunk } from './listings'
import { getAdapter } from './registry'
import type { MarketplaceChannel } from './types'

// A channel that takes prices apart from its listings (pushPrices) gets the store's price and MRP of each
// listed unit whose listed ones differ; what it accepts becomes the listing's price.

export interface PriceRow {
  sku: string
  price: string | number | null
  mrp: string | number | null
  listed_price: string | number | null
  listed_mrp: string | number | null
}

export async function marketPriceRows(channel: MarketplaceChannel): Promise<PriceRow[]> {
  return queryMany<PriceRow>(
    `SELECT l.marketplace_sku AS sku, COALESCE(sv.price, v.price, p.base_price) AS price, COALESCE(sv.mrp, v.mrp, p.mrp) AS mrp, l.listed_price, l.listed_mrp
       FROM marketplace_listings l
       JOIN products p ON p.id = l.product_id
       LEFT JOIN product_variants v ON v.id = l.variant_id
       LEFT JOIN product_sub_variants sv ON sv.id = l.sub_variant_id
      WHERE l.channel = $1 AND l.marketplace_sku IS NOT NULL AND l.status IN ('mapped', 'submitted', 'live')
        AND ${unitListedSql(channel, 'l.product_id', 'l.variant_id', 'l.sub_variant_id')}
      ORDER BY l.marketplace_sku`,
    [channel]
  )
}

const num = (v: string | number | null): number | null => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

/** The rows whose price or MRP on the channel is not the store's; a unit without a price is left alone. */
export function pricesToSend(rows: PriceRow[], currency: string): PriceUpdate[] {
  const out: PriceUpdate[] = []
  for (const r of rows) {
    const price = num(r.price)
    if (price == null || price <= 0) continue
    const mrp = num(r.mrp)
    if (price === num(r.listed_price) && (mrp == null || mrp === num(r.listed_mrp))) continue
    out.push({ sku: r.sku, price, mrp, currency })
  }
  return out
}

/** Null when the channel takes no prices of their own. */
export async function pushMarketplacePrices(channel: MarketplaceChannel, opts: { adapter?: MarketplaceAdapter } = {}): Promise<RunResult | null> {
  const creds = await resolveMarketplaceCreds(channel)
  if (!creds) throw new IntegrationNotConnectedError(MARKETPLACE_PROVIDER[channel], getCurrentTenantId() ?? 'platform')
  const adapter = opts.adapter ?? getAdapter(channel, creds)
  if (!adapter.pushPrices || adapter.fileOnly) return null
  const { currency } = await getStoreRegion()
  const size = resolveEndpoints(channel, creds).batch.inventory
  return withChannelLock(channel, `${channel}_prices`, 'prices', async ({ step, counts, errors }) => {
    const send = pricesToSend(await marketPriceRows(channel), currency)
    counts.changed = send.length
    for (const batch of chunk(send, size)) {
      await step('pushed', async () => {
        const results = await adapter.pushPrices!(batch)
        const ok = new Set(results.filter(r => r.ok).map(r => r.sku))
        const taken = batch.filter(b => ok.has(b.sku))
        if (taken.length) {
          await query(
            `UPDATE marketplace_listings l SET listed_price = r.price, listed_mrp = COALESCE(r.mrp, l.listed_mrp), updated_at = now()
               FROM jsonb_to_recordset($2::jsonb) AS r(sku text, price numeric, mrp numeric)
              WHERE l.channel = $1 AND l.marketplace_sku = r.sku`,
            [channel, JSON.stringify(taken)]
          )
        }
        const failed = results.filter(r => !r.ok)
        if (failed.length) {
          counts.failed = (counts.failed ?? 0) + failed.length
          errors.push({ step: 'pushed', message: `${failed[0].sku}: ${failed[0].error ?? 'refused'}${failed.length > 1 ? ` (+${failed.length - 1} more)` : ''}` })
        }
        return taken.length
      })
    }
  })
}
