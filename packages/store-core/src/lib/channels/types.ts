import { channelPagePath, channelScopes, sharedRouteSpecs, type MarketplaceChannelId } from '../marketplace/channels'

const FIXED = ['gmc', 'amazon', 'amazon_ads', 'meta_ads', 'social', 'razorpay', 'myntra', 'ajio', 'flipkart', 'myntra_ads', 'ajio_ads', 'flipkart_ads'] as const
export type Channel = (typeof FIXED)[number] | MarketplaceChannelId
// Sales channels of the description that have no fixed entry join at the end.
export const CHANNELS: readonly Channel[] = [...FIXED, ...sharedRouteSpecs().map(c => c.id as Channel)]

export type Severity = 'info' | 'warning' | 'critical'

export interface ChangeActor {
  adminId: string | null
  email: string | null
}

/** Display name, admin console path and the scope that may see each channel. */
export const CHANNEL_INFO = {
  gmc: { label: 'Google Merchant', path: '/merchant', readScope: 'merchant_sync:read' },
  amazon: { label: 'Amazon', path: '/amazon', readScope: 'amazon:read' },
  amazon_ads: { label: 'Amazon Ads', path: '/amazon-ads', readScope: 'amazon_ads:read' },
  meta_ads: { label: 'Meta Ads', path: '/meta-ads', readScope: 'meta_ads:read' },
  social: { label: 'Social', path: '/social-posts', readScope: 'social:read' },
  razorpay: { label: 'Razorpay', path: '/financial?tab=razorpay', readScope: 'financial:read' },
  myntra: { label: 'Myntra', path: '/myntra', readScope: 'myntra:read' },
  ajio: { label: 'AJIO', path: '/ajio', readScope: 'ajio:read' },
  flipkart: { label: 'Flipkart', path: '/flipkart', readScope: 'flipkart:read' },
  myntra_ads: { label: 'Myntra Ads', path: '/myntra-ads', readScope: 'myntra_ads:read' },
  ajio_ads: { label: 'AJIO Ads', path: '/ajio-ads', readScope: 'ajio_ads:read' },
  flipkart_ads: { label: 'Flipkart Ads', path: '/flipkart-ads', readScope: 'flipkart_ads:read' },
  ...Object.fromEntries(sharedRouteSpecs().map(c => [c.id, { label: c.name, path: channelPagePath(c), readScope: channelScopes(c.id).read }])),
} as Record<Channel, { label: string; path: string; readScope: string }>

// Advisory lock keys, one per channel job. Existing keys elsewhere: 84219575/6 (Amazon push and
// status), 84219591 (Google Ads sync).
const FIXED_LOCKS = {
  gmc_reports: 84219601,
  gmc_issues: 84219602,
  amazon_pricing: 84219611,
  amazon_fees: 84219612,
  amazon_orders: 84219613,
  amazon_stock: 84219614,
  amazon_reports: 84219615,
  amazon_repricer: 84219616,
  amazon_ads_sync: 84219621,
  meta_ads_sync: 84219631,
  meta_capi: 84219632,
  social_insights: 84219641,
  social_inbox: 84219642,
  social_catalog: 84219643,
  razorpay_settlements: 84219651,
  razorpay_sweep: 84219652,
  myntra_sync: 84219661,
  myntra_settlements: 84219662,
  myntra_stock: 84219663,
  ajio_sync: 84219671,
  ajio_settlements: 84219672,
  ajio_stock: 84219673,
  myntra_ads_import: 84219681,
  ajio_ads_import: 84219682,
  flipkart_ads_import: 84219683,
  flipkart_sync: 84219691,
  flipkart_settlements: 84219692,
  flipkart_stock: 84219693,
} as const

const MARKETPLACE_JOBS = ['sync', 'settlements', 'stock', 'prices'] as const
export type ChannelLock = keyof typeof FIXED_LOCKS | `${MarketplaceChannelId}_${(typeof MARKETPLACE_JOBS)[number]}`

// A shared-route channel's keys come from its id (FNV-1a), in a range of their own: stable whatever the list's order.
const lockBase = (id: string): number => {
  let h = 0x811c9dc5
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0
  return 84300000 + (h % 20000) * 4
}

export const CHANNEL_LOCKS = {
  ...FIXED_LOCKS,
  ...Object.fromEntries(sharedRouteSpecs().flatMap(c => MARKETPLACE_JOBS.map((job, i) => [`${c.id}_${job}`, lockBase(c.id) + i + 1]))),
} as Record<ChannelLock, number>
