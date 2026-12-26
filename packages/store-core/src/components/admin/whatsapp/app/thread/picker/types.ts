import type { AskedPrice } from '@/lib/catalog/asked-price'
import type { CatalogMatch } from '@/lib/support/inbox-types'

export interface StockVariant {
  variantId: string
  name: string
  sku: string | null
  price: number
  asked?: AskedPrice
  inStock: boolean
}

/** A catalog match as the picker's search returns it: with its stock state and active variants. */
export type PickerMatch = CatalogMatch & { inStock?: boolean; variants?: StockVariant[] }

/** A variant of the product as its own pick (the catalog sells it under the variant's name and price). */
export const variantMatch = (m: CatalogMatch, v: StockVariant): CatalogMatch => ({ ...m, variantId: v.variantId, name: `${m.name} (${v.name})`, sku: v.sku ?? m.sku, price: v.price || m.price, asked: v.asked })

export const alertKey = (productId: string, variantId?: string | null) => `${productId}:${variantId ?? ''}`
