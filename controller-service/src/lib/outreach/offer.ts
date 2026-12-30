import { SHOWCASE_PRICES_INR, type ShowcaseItem } from '@jeffi/pricing'

// What an agent may offer a business and at what price, read in one place. Prices come from the Showcase price list,
// never typed in a prompt: India's, which every new Showcase workspace pays (infra/docs/STORES_ABROAD.md, before billing abroad).

export type PricedItem = Exclude<ShowcaseItem, 'studio_change'>

/** Each price as the agent says it. */
export type SpokenPrices = Readonly<Record<PricedItem, string>>

const rupees = (id: PricedItem) => `₹${SHOWCASE_PRICES_INR[id].toLocaleString('en-IN')}`

const INDIA: SpokenPrices = {
  showcase_site: rupees('showcase_site'),
  showcase_multilingual: rupees('showcase_multilingual'),
  showcase_redesign: rupees('showcase_redesign'),
  showcase_picture: rupees('showcase_picture'),
}

/** A price as the agent says it, e.g. "₹199": India's, unless `prices` has those of the person's country. */
export const spokenPrice = (id: PricedItem, prices?: SpokenPrices | null): string => (prices ?? INDIA)[id]

// Whether the custom design made from their own wishes is on sale: the custom design's own switch.
export { customDesignOn } from '@controller/lib/showcase-custom/switch'
