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
}

const FIXED = {
  amazon: { name: 'Amazon', writeScope: 'amazon:write', subOptions: true },
  flipkart: { name: 'Flipkart', writeScope: 'flipkart:write', subOptions: true },
  myntra: { name: 'Myntra', writeScope: 'myntra:write', subOptions: true },
  ajio: { name: 'AJIO', writeScope: 'ajio:write', subOptions: true },
  gmc: { name: 'Google', writeScope: 'merchant_sync:write', subOptions: false },
  meta_ads: { name: 'Meta', writeScope: 'meta_ads:write', subOptions: false },
} as const satisfies Partial<Record<Channel, Entry>>

export type ProductChannel = keyof typeof FIXED | MarketplaceChannelId

// Sales channels of the description on the shared routes (eBay…) join with their own name and write scope.
const ENTRIES = {
  ...FIXED,
  ...Object.fromEntries(sharedRouteSpecs().map(c => [c.id, { name: c.name, writeScope: channelScopes(c.id).write, subOptions: c.subOptions }])),
} as Record<ProductChannel, Entry>

export const PRODUCT_CHANNELS = Object.keys(ENTRIES) as ProductChannel[]

export const isProductChannel = (c: unknown): c is ProductChannel => typeof c === 'string' && Object.hasOwn(ENTRIES, c)

export const productChannel = (channel: ProductChannel): Entry & { path: string; readScope: string } => ({
  ...ENTRIES[channel],
  path: CHANNEL_INFO[channel].path,
  readScope: CHANNEL_INFO[channel].readScope,
})
