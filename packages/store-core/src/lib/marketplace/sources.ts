// Order sources that are marketplace sales (client-safe: reads only channels.ts).
import { salesChannels, type SalesChannelId } from './channels'

/** A payout's factor to the store's currency: 1 in it, by breakdown.store_net in another, NULL (left out) without that. */
export const payoutStoreFactor = (a: string, storeCurrency = 'public.store_currency()') =>
  `CASE WHEN ${a}.currency IS NULL OR upper(${a}.currency) = upper(${storeCurrency}) THEN 1 ELSE (${a}.breakdown->>'store_net')::numeric / NULLIF(${a}.net_amount, 0) END`

export type MarketplaceSource = SalesChannelId
export const MARKETPLACE_SOURCES: readonly MarketplaceSource[] = salesChannels().map(c => c.id as MarketplaceSource)

export const MARKETPLACE_LABELS = Object.fromEntries(salesChannels().map(c => [c.id, c.name])) as Record<MarketplaceSource, string>

export function isMarketplaceSource(s: string | null | undefined): s is MarketplaceSource {
  return !!s && (MARKETPLACE_SOURCES as readonly string[]).includes(s)
}

/** SQL list literal for `source IN ${MARKETPLACE_SOURCES_SQL}`. */
export const MARKETPLACE_SOURCES_SQL = `(${MARKETPLACE_SOURCES.map(s => `'${s}'`).join(', ')})`
