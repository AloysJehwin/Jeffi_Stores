import { CHANNEL_INFO, type Channel } from './types'

// The channels whose products the store chooses (product-choice.ts). One entry here gives a channel the choice: the gate
// its pushes ask, the list in its console, the switch on the product and the filter on the Products page.

interface Entry {
  /** The name in a sentence: "On Google". */
  name: string
  writeScope: string
  /** It sells sub-options one by one; for the others a choice ends at the option. */
  subOptions: boolean
  /** Files are carried to it by hand: what is matched with a listing there is live, and nothing is sent from here. */
  byFile?: boolean
  /** It doesn't tell the store what became of a product there. */
  silent?: boolean
}

const ENTRIES = {
  amazon: { name: 'Amazon', writeScope: 'amazon:write', subOptions: true },
  flipkart: { name: 'Flipkart', writeScope: 'flipkart:write', subOptions: true },
  myntra: { name: 'Myntra', writeScope: 'myntra:write', subOptions: true },
  ajio: { name: 'AJIO', writeScope: 'ajio:write', subOptions: true, byFile: true },
  gmc: { name: 'Google', writeScope: 'merchant_sync:write', subOptions: false },
  meta_ads: { name: 'Meta', writeScope: 'meta_ads:write', subOptions: false, silent: true },
} as const satisfies Partial<Record<Channel, Entry>>

export type ProductChannel = keyof typeof ENTRIES

export const PRODUCT_CHANNELS = Object.keys(ENTRIES) as ProductChannel[]

export const isProductChannel = (c: unknown): c is ProductChannel => typeof c === 'string' && Object.hasOwn(ENTRIES, c)

export const productChannel = (channel: ProductChannel): Entry & { path: string; readScope: string } => ({
  ...ENTRIES[channel],
  path: CHANNEL_INFO[channel].path,
  readScope: CHANNEL_INFO[channel].readScope,
})

/** Where something the store lists on a channel stands there: `not_sent` is on its way, `blocked` can't go yet. */
export const PRODUCT_STATES = ['live', 'sent', 'problem', 'not_sent', 'blocked'] as const
export type ProductState = (typeof PRODUCT_STATES)[number]
