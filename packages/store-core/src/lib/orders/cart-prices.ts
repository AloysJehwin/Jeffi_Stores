import { sellingUnitPrice } from '@jeffi/api-contracts/src/selling-units'
import { query, queryMany } from '@/lib/shared/db'
import { roundStoreMoney } from '@/lib/orders/store-money'
import { ownUnitPrice } from '@/lib/catalog/pricing'

interface PricedLine {
  product_id: string
  variant_id?: string | null
  sub_variant_id?: string | null
  buy_mode?: string | null
  price_at_addition: number | string
}

const hasNoOption = (l: PricedLine) => !l.variant_id && !l.sub_variant_id
const keyOf = (l: { product_id: string; buy_mode?: string | null }) => `${l.product_id}:${l.buy_mode || 'unit'}`

/** Today's price, per unit bought, of each of the customer's lines without an option. */
async function ownLinePrices(userId: string, gstEnabled: boolean) {
  const rows = await queryMany<{
    id: string
    product_id: string
    buy_mode: string | null
    base_price: string | number
    price_ex_gst: string | number | null
    gst_percentage: string | number | null
    factor: string | number | null
    currency?: string | null
  }>(
    `SELECT ci.id, ci.product_id, ci.buy_mode, p.base_price, p.price_ex_gst, p.gst_percentage,
            (SELECT pu.factor FROM product_units pu
              WHERE pu.product_id = ci.product_id AND pu.unit = ci.buy_mode AND ci.buy_mode <> 'unit'
                AND pu.variant_id IS NULL AND pu.sub_variant_id IS NULL LIMIT 1) AS factor,
            public.store_currency() AS currency
       FROM cart_items ci JOIN products p ON p.id = ci.product_id
      WHERE ci.user_id = $1 AND ci.variant_id IS NULL AND ci.sub_variant_id IS NULL`,
    [userId]
  )
  return rows
    // A pack or weight multiple rounds at the store currency's minor unit, as resolveBuyNowItem does.
    .map(r => ({ id: r.id, key: keyOf(r), price: roundStoreMoney(sellingUnitPrice(ownUnitPrice(r, gstEnabled), r.factor), r.currency) }))
    .filter(r => r.price > 0)
}

/** The lines as checkout will charge them: one without an option at today's price, the others as saved. Writes nothing. */
export async function withCurrentPrices<T extends PricedLine>(userId: string, lines: T[], gstEnabled: boolean): Promise<T[]> {
  if (!lines.some(hasNoOption)) return lines
  const prices = new Map((await ownLinePrices(userId, gstEnabled)).map(r => [r.key, r.price]))
  return lines.map(l => (hasNoOption(l) && prices.has(keyOf(l)) ? { ...l, price_at_addition: prices.get(keyOf(l))! } : l))
}

/**
 * Saves today's price on the lines without an option, for a checkout about to be priced. Never call it while a
 * payment is being confirmed: that compares the cart with the one the payment started from.
 */
export async function refreshCartPrices(userId: string, gstEnabled: boolean): Promise<void> {
  const lines = await ownLinePrices(userId, gstEnabled)
  if (!lines.length) return
  await query(
    `UPDATE cart_items ci SET price_at_addition = v.price
       FROM unnest($2::uuid[], $3::numeric[]) AS v(id, price)
      WHERE ci.id = v.id AND ci.user_id = $1 AND ci.price_at_addition <> v.price`,
    [userId, lines.map(l => l.id), lines.map(l => l.price)]
  )
}
