// Price messages for a store abroad: amounts in its currency, a list price in place of MRP, nothing about GST.
import type { ProductMsg } from '@/lib/catalog/product-msg'
import { moneyText } from '@/lib/orders/store-money'
import type { StoreRegion } from '@/lib/region/store-region'

const PRICE = 'productValidation.price.'
const EX_GST = new Set(['priceExGst', 'mrpExGst'])
const LIST_PRICE = new Map([
  ['notNumber', 'must be a number.'],
  ['negative', 'cannot be negative.'],
  ['tooLarge', 'is too large.'],
])

/** One price message (from priceMsgs) as the store words it; India's is unchanged. Abroad the database keeps the ex-GST
 *  copies equal to the entered prices (price_as_entered), so nothing is said about them. */
export function storePriceMsg(m: ProductMsg, region: Pick<StoreRegion, 'isIndia' | 'currency'>): ProductMsg[] {
  if (region.isIndia) return [m]
  const code = m.key.startsWith(PRICE) ? m.key.slice(PRICE.length) : ''
  if (code === 'exGstAboveMrp' || EX_GST.has(String(m.values?.field))) return []
  const tail = m.values?.field === 'mrp' ? LIST_PRICE.get(code) : undefined
  if (tail) return [{ ...m, key: `${PRICE}${code}ListPrice`, text: `list price ${tail}` }]
  if (code !== 'aboveMrp') return [m]
  const price = moneyText(Number(m.values?.price), region.currency)
  const mrp = moneyText(Number(m.values?.mrp), region.currency)
  return [{ ...m, key: `${PRICE}aboveListPrice`, values: { price, mrp }, text: `selling price (${price}) cannot be higher than the list price (${mrp}).` }]
}
