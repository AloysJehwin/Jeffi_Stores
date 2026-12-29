import { channelScopes, sharedRouteSpecs, type MarketplaceChannelId } from '../marketplace/channels'
import { CHANNEL_INFO, type Channel } from './types'

// The channels whose products the store chooses (product-choice.ts). One entry here gives a channel the choice: the gate
// its pushes ask, the list in its console, the switch on the product and the filter on the Products page.

interface Entry {
  /** The name in a sentence: "On Google". */
  name: string
  writeScope: string
  /** It sells sub-options one by one; for the others a choice ends at the option. */
  subOptions: boolean
  /** What taking something off does there: its stock goes to 0 where nothing else is said (and its listing is switched
   *  off), the next stock file says 0 because files are carried there by hand, or it leaves the feed. */
  off?: 'stock' | 'inactive' | 'file' | 'feed'
  /** What is chosen goes there with the next push; for the others somebody sends or exports it. */
  auto?: boolean
  /** It takes products that are switched off in the store, as out of stock. */
  inactive?: boolean
  /** It doesn't tell the store what became of a product there. */
  silent?: boolean
  /** The tab of its console with these products, where it isn't "products". */
  tab?: string
}

const FIXED = {
  amazon: { name: 'Amazon', writeScope: 'amazon:write', subOptions: true, auto: true },
  flipkart: { name: 'Flipkart', writeScope: 'flipkart:write', subOptions: true, off: 'inactive' },
  myntra: { name: 'Myntra', writeScope: 'myntra:write', subOptions: true },
  ajio: { name: 'AJIO', writeScope: 'ajio:write', subOptions: true, off: 'file' },
  // Taking something off sends stock 0 (Konnect, or the next stock file).
  jiomart: { name: 'JioMart', writeScope: 'jiomart:write', subOptions: true },
  gmc: { name: 'Google', writeScope: 'merchant_sync:write', subOptions: false, off: 'feed', auto: true, inactive: true, tab: 'choice' },
  meta_ads: { name: 'Meta', writeScope: 'meta_ads:write', subOptions: false, off: 'feed', auto: true, silent: true },
} as const satisfies Partial<Record<Channel, Entry>>

export type ProductChannel = keyof typeof FIXED | MarketplaceChannelId

// Sales channels of the description on the shared routes (eBay…) join with their own name and write scope.
const ENTRIES = {
  ...FIXED,
  ...Object.fromEntries(sharedRouteSpecs().map(c => [c.id, { name: c.name, writeScope: channelScopes(c.id).write, subOptions: c.subOptions }])),
} as Record<ProductChannel, Entry>

export const PRODUCT_CHANNELS = Object.keys(ENTRIES) as ProductChannel[]

export const isProductChannel = (c: unknown): c is ProductChannel => typeof c === 'string' && Object.hasOwn(ENTRIES, c)

export function productChannel(channel: ProductChannel): Entry & { off: NonNullable<Entry['off']>; path: string; readScope: string } {
  const entry: Entry = ENTRIES[channel]
  const { path, readScope } = CHANNEL_INFO[channel]
  return { ...entry, off: entry.off ?? 'stock', path, readScope }
}

/** The channel's products in its console, with one of them searched for. */
export function productsPath(channel: ProductChannel, search?: string | null): string {
  const { path, tab = 'products' } = productChannel(channel)
  return `${path}?${new URLSearchParams({ tab, ...(search ? { search } : {}) })}`
}

/** Where something the store lists on a channel stands there: `not_sent` is on its way, `blocked` can't go yet. */
export const PRODUCT_STATES = ['live', 'sent', 'problem', 'not_sent', 'blocked'] as const
export type ProductState = (typeof PRODUCT_STATES)[number]
