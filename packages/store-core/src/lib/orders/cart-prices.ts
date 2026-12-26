import { sellingUnitPrice } from '@jeffi/api-contracts/src/selling-units'
import { query, queryMany } from '@/lib/shared/db'
import { roundStoreMoney } from '@/lib/orders/store-money'
import { ownUnitPrice } from '@/lib/catalog/pricing'
import { boughtUnits } from '@/lib/catalog/bought-unit'
import { packsFor } from '@/lib/catalog/selling-unit'
import { getStoreRegion } from '@/lib/region/store-region-server'

interface PricedLine {
  product_id: string
  variant_id?: string | null
  sub_variant_id?: string | null
  quantity?: number | string
  buy_mode?: string | null
  buy_unit?: string | null
  price_at_addition: number | string
}

/** What makes two cart rows the same line (the index cart_items_upsert_key). */
export const CART_LINE_KEY = `user_id, product_id, COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
         COALESCE(sub_variant_id, '00000000-0000-0000-0000-000000000000'::uuid), buy_mode`

/** Adding to a line that is there: the quantities and the picked services add up; one saved for later starts afresh. */
export const ADD_TO_LINE = `
         quantity = CASE WHEN cart_items.saved_for_later THEN EXCLUDED.quantity ELSE cart_items.quantity + EXCLUDED.quantity END,
         price_at_addition = CASE WHEN cart_items.saved_for_later OR (cart_items.variant_id IS NULL AND cart_items.sub_variant_id IS NULL)
                                  THEN EXCLUDED.price_at_addition ELSE cart_items.price_at_addition END,
         buy_unit = CASE WHEN cart_items.saved_for_later THEN EXCLUDED.buy_unit ELSE cart_items.buy_unit END,
         addon_ids = CASE WHEN cart_items.saved_for_later THEN EXCLUDED.addon_ids
                          ELSE ARRAY(SELECT DISTINCT unnest(cart_items.addon_ids || EXCLUDED.addon_ids)) END,
         saved_for_later = FALSE,
         saved_at = NULL,
         updated_at = NOW()`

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

/**
 * The lines as checkout will charge them: one without an option at today's price, the others as saved, and one of pieces
 * that are sold by the pack as packs (savePackLines). Writes nothing.
 */
export async function withCurrentPrices<T extends PricedLine>(userId: string, lines: T[], gstEnabled: boolean): Promise<T[]> {
  if (!lines.some(hasNoOption)) return inPacks(lines)
  const prices = new Map((await ownLinePrices(userId, gstEnabled)).map(r => [r.key, r.price]))
  return inPacks(lines.map(l => (hasNoOption(l) && prices.has(keyOf(l)) ? { ...l, price_at_addition: prices.get(keyOf(l))! } : l)))
}

/** A line that names no unit: one piece each, at the price of one. */
export const namesNoUnit = (l: Pick<PricedLine, 'buy_mode'>) => !l.buy_mode || l.buy_mode === 'unit'
const unitRequest = (l: PricedLine) => ({
  productId: l.product_id,
  variantId: l.variant_id,
  subVariantId: l.sub_variant_id,
  buyUnit: l.buy_unit,
})
const optionOf = (l: PricedLine) => `${l.product_id}:${l.variant_id ?? ''}:${l.sub_variant_id ?? ''}`
const samePack = <L extends PricedLine>(lines: L[], l: PricedLine, buyMode: string): L | undefined =>
  lines.find(o => o.buy_mode === buyMode && optionOf(o) === optionOf(l))

/** Ten pieces from before are one box of ten, at the price of the box; three are one box as well. */
export async function inPacks<T extends PricedLine>(lines: T[]): Promise<T[]> {
  const pieces = lines.filter(namesNoUnit)
  const bought = await boughtUnits(pieces.map(unitRequest))
  if (!bought.some(b => b.unit)) return lines
  const { currency } = await getStoreRegion()
  return lines.flatMap((l): T[] => {
    const b = bought[pieces.indexOf(l)]
    if (!b?.unit) return [l]
    const quantity = b.chosen ? packsFor(Number(l.quantity), b.unit, Number(samePack(lines, l, b.buyMode)?.quantity ?? 0)) : l.quantity
    // The line beside it is at the most that can be bought.
    if (!Number(quantity)) return []
    return [{
      ...l,
      quantity,
      price_at_addition: roundStoreMoney(sellingUnitPrice(Number(l.price_at_addition), b.unit.factor), currency),
      buy_mode: b.buyMode,
      buy_unit: b.buyUnit,
      unit_factor: b.unit.factor,
      ...('cart_item_unit' in l ? { cart_item_unit: b.unit } : {}),
    }]
  })
}

interface SavedLine extends PricedLine {
  id: string
  quantity: string
  saved: boolean
}

/**
 * Saves such lines as the packs they are shown as: into the line of the same pack where the cart has one, as adding it
 * again would. Lines saved for later wait until they are back in the cart. Never while a payment is being confirmed.
 * With `changed`, only that line, as the number of packs the customer set. True when there were any: a page opened
 * before may still show the price of the pieces.
 */
export async function savePackLines(userId: string, changed?: { id: string; quantity: number }): Promise<boolean> {
  const lines =
    (await queryMany<SavedLine>(
      `SELECT id, product_id::text, variant_id::text, sub_variant_id::text, quantity::text, buy_mode, buy_unit, price_at_addition::text,
              COALESCE(saved_for_later, FALSE) AS saved
         FROM cart_items WHERE user_id = $1`,
      [userId]
    )) ?? []
  const old = lines.filter(l => !l.saved && namesNoUnit(l) && (!changed || l.id === changed.id))
  const bought = await boughtUnits(old.map(unitRequest))
  if (!bought.some(b => b.unit)) return false
  const { currency } = await getStoreRegion()
  for (const [i, l] of old.entries()) {
    const { unit, buyMode, chosen } = bought[i]
    if (!unit) continue
    const same = samePack(lines, l, buyMode)
    const inCart = same && !same.saved ? Number(same.quantity) : 0
    const quantity = changed ? changed.quantity : chosen ? packsFor(Number(l.quantity), unit, inCart) : l.quantity
    const price = roundStoreMoney(sellingUnitPrice(Number(l.price_at_addition), unit.factor), currency)
    if (same?.saved) {
      await changePlaces(userId, l.id, same.id, { quantity, price, factor: unit.factor })
      continue
    }
    await query(
      `WITH old AS (DELETE FROM cart_items WHERE id = $1 AND user_id = $2 AND buy_mode = 'unit' RETURNING *)
       INSERT INTO cart_items (id, user_id, product_id, variant_id, sub_variant_id, quantity, price_at_addition, buy_mode, buy_unit, addon_ids, created_at)
       SELECT id, user_id, product_id, variant_id, sub_variant_id, $3, $4, $5::varchar, $5::varchar, addon_ids, created_at FROM old
       ON CONFLICT (${CART_LINE_KEY}) DO UPDATE SET ${ADD_TO_LINE}`,
      [l.id, userId, quantity, price, buyMode]
    )
  }
  return true
}

/**
 * The same pack is saved for later, and a pack has one row: that row takes the packs in the cart, and the row of the
 * pieces what is saved for later, as pieces, which is shown as the same number of packs. Doing it twice changes nothing.
 */
async function changePlaces(userId: string, piecesId: string, packId: string, now: { quantity: number | string; price: number; factor: number }) {
  await query(
    `UPDATE cart_items ci
        SET quantity = v.quantity, price_at_addition = v.price, addon_ids = v.addon_ids, created_at = v.created_at,
            saved_for_later = v.saved_at IS NOT NULL, saved_at = v.saved_at, updated_at = NOW()
       FROM (
         SELECT $3::uuid AS id, $4::numeric AS quantity, $5::numeric AS price, p.addon_ids, p.created_at, NULL::timestamptz AS saved_at
           FROM cart_items p WHERE p.id = $2::uuid AND NOT p.saved_for_later
         UNION ALL
         SELECT $2::uuid, s.quantity * $6::numeric, ROUND(s.price_at_addition / $6::numeric, 2), s.addon_ids, s.created_at, COALESCE(s.saved_at, NOW())
           FROM cart_items s WHERE s.id = $3::uuid AND s.saved_for_later
       ) v
      WHERE ci.id = v.id AND ci.user_id = $1`,
    [userId, piecesId, packId, now.quantity, now.price, now.factor]
  )
}

/**
 * Saves today's price on the lines without an option, for a checkout about to be priced. Never call it while a
 * payment is being confirmed: that compares the cart with the one the payment started from. True when a line of pieces
 * became packs (savePackLines).
 */
export async function refreshCartPrices(userId: string, gstEnabled: boolean): Promise<boolean> {
  const madePacks = await savePackLines(userId)
  const lines = await ownLinePrices(userId, gstEnabled)
  if (!lines.length) return madePacks
  await query(
    `UPDATE cart_items ci SET price_at_addition = v.price
       FROM unnest($2::uuid[], $3::numeric[]) AS v(id, price)
      WHERE ci.id = v.id AND ci.user_id = $1 AND ci.price_at_addition <> v.price`,
    [userId, lines.map(l => l.id), lines.map(l => l.price)]
  )
  return madePacks
}
