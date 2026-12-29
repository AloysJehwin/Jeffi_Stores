import { SHOWCASE_MULTILINGUAL_PRICE_INR, SHOWCASE_PICTURE_PRICE_INR, SHOWCASE_PRICE_INR, SHOWCASE_REDESIGN_PRICE_INR } from '@/lib/showcase/types'

// What an agent may offer a business and at what price, read in one place. Prices come from the Showcase price list,
// never typed in a prompt; prices with the store's own currency replace the rupee list here, and nothing else changes.

export type PricedItem = 'showcase_site' | 'showcase_multilingual' | 'showcase_redesign' | 'showcase_picture'

const INR: Record<PricedItem, number> = {
  showcase_site: SHOWCASE_PRICE_INR,
  showcase_multilingual: SHOWCASE_MULTILINGUAL_PRICE_INR,
  showcase_redesign: SHOWCASE_REDESIGN_PRICE_INR,
  showcase_picture: SHOWCASE_PICTURE_PRICE_INR,
}

/** A price as the agent says it, e.g. "₹199". */
export const spokenPrice = (id: PricedItem): string => `₹${INR[id].toLocaleString('en-IN')}`

/** The custom design made from their own wishes is on sale (SHOWCASE_CUSTOM_DESIGN); off unless set. */
export const customDesignOn = (): boolean => /^(1|true|on|yes)$/i.test((process.env.SHOWCASE_CUSTOM_DESIGN ?? '').trim())
