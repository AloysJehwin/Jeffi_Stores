import { salesChannels, type SalesChannelId, type SalesChannelSpec } from '@/lib/marketplace/channels'

// The marketing pages for selling on several marketplaces: /sell, one page per marketplace and one per topic.

export const SELL_CHANNELS = ['amazon', 'flipkart', 'myntra', 'ajio', 'jiomart', 'ebay'] as const satisfies readonly SalesChannelId[]
export type SellChannel = (typeof SELL_CHANNELS)[number]

/** `demo`: the app whose walkthrough the page shows. */
export const SELL_TOPICS = [
  { slug: 'stock', demo: 'inventory', art: 'parcel' },
  { slug: 'orders', demo: 'orders', art: 'store' },
  { slug: 'listings', demo: 'field-maps', art: 'documents' },
  { slug: 'profit', demo: 'payouts', art: 'wallet' },
] as const
export type SellTopic = (typeof SELL_TOPICS)[number]

/** The marketplace as customers say it: "JioMart", not "JioMart (Reliance)". */
export function sellChannel(id: string): { id: SellChannel; name: string; mark: SalesChannelSpec['mark'] } | null {
  const spec = (SELL_CHANNELS as readonly string[]).includes(id) ? salesChannels().find(c => c.id === id) : undefined
  return spec ? { id: id as SellChannel, name: spec.name.replace(/ \(.*/, ''), mark: spec.mark } : null
}
export const sellChannelList = () => SELL_CHANNELS.map(sellChannel).filter(c => c !== null)
export const sellTopic = (slug: string) => SELL_TOPICS.find(s => s.slug === slug) ?? null

export const SELL_PATHS = ['/sell', ...SELL_CHANNELS.map(c => `/sell/${c}`), ...SELL_TOPICS.map(s => `/sell/${s.slug}`)]
