// The tax of a store abroad that charges one (regime `simple`), as its apps use it: worked out for an order once its rows
// are written, and beforehand for a checkout or a change. The rule is in @jeffi/gst.
import 'server-only'
import { TAX_RATES_SQL, lessBusiness, taxOrderRows, taxRateFromRow, workOutTax, type OrderTaxColumns, type TaxDb, type TaxLine } from '@jeffi/gst'
import { queryMany } from '@/lib/shared/db'
import { getStoreRegion } from '@/lib/region/store-region-server'
import type { StoredTaxRate } from './rates'

export const loadTaxRates = async (): Promise<StoredTaxRate[]> => (await queryMany(TAX_RATES_SQL)).map(taxRateFromRow)

/** taxOrderRows in this store's region: the last step of the transaction that wrote an order, before its payment. */
export async function taxOrder(client: TaxDb, orderId: string, changed = false): Promise<OrderTaxColumns | null> {
  return taxOrderRows(client, orderId, await getStoreRegion(), changed)
}

export interface TaxPreview {
  lines: TaxLine[]
  /** What comes on top of the prices; 0 when they include the tax. */
  added: number
  included: boolean
}

/** What an order of these lines would be taxed; null for a store that charges none. Amounts as the store prices them. */
export async function taxPreview(input: {
  lines: { productId?: string | null; amount: number }[]
  discount?: number
  /** A business buyer's own discount: it falls on the categories agreed with them. */
  business?: { userId: string; amount: number } | null
  shipping?: number
  country?: string | null
  state?: string | null
  /** For a change to an order that carries a tax: worked out even when the store has stopped charging it since. */
  taxed?: boolean
}): Promise<TaxPreview | null> {
  const region = await getStoreRegion()
  if (region.isIndia || (region.taxRegime !== 'simple' && !input.taxed)) return null
  const ids = [...new Set(input.lines.flatMap(l => (l.productId ? [l.productId] : [])))]
  const [rates, products] = await Promise.all([
    loadTaxRates(),
    ids.length
      ? queryMany<{ id: string; tax_class: string | null; pct: string }>(
          `SELECT p.id::text AS id, p.tax_class, COALESCE(d.discount_pct, 0) AS pct FROM products p
             LEFT JOIN business_discounts d ON d.user_id = $2::uuid AND d.category_id = p.category_id WHERE p.id = ANY($1::uuid[])`,
          [ids, input.business?.userId ?? null]
        )
      : [],
  ])
  const productOf = new Map(products.map(r => [r.id, r]))
  const own = input.lines.map(l => (l.productId ? productOf.get(l.productId) : undefined))
  const goods = input.lines.flatMap((l, i) => (l.productId ? [i] : []))
  const left = lessBusiness(goods.map(i => input.lines[i].amount), goods.map(i => Number(own[i]?.pct) || 0), input.business?.amount ?? 0, region.currency)
  const amounts = input.lines.map((l, i) => (goods.includes(i) ? left[goods.indexOf(i)] : l.amount))
  const included = region.pricesIncludeTax !== false
  const { lines, added } = workOutTax({
    parts: amounts.map((amount, i) => ({ amount, taxClass: own[i]?.tax_class })),
    discount: input.discount,
    shipping: input.shipping,
    rates,
    to: { country: input.country || region.country, region: input.state },
    home: region.country,
    pricesIncludeTax: included,
    currency: region.currency,
  })
  return { lines, added, included }
}
