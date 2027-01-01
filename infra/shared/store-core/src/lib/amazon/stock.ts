import { query, queryMany } from '@/lib/shared/db'
import { readSetting } from '@/lib/google-ads/notify'
import { channelStockMode, hasTypedStock, ownStockSql, startOwnStock, type StockMode } from '@/lib/channels/channel-stock'
import { withChannelLock, errorText, type RunResult } from '@/lib/channels/sync-run'
import { desiredQuantity } from '@/lib/marketplace/stock-number'
import { AMAZON_PUSH_DISABLED, patchListingsItem } from './client'
import { submissionProblems } from './submission'
import { stillOnSale, unlistedOnAmazon } from './taken-off'

// Merchant-fulfilled stock to Amazon. With stock validation on our inventory is the source of truth: what Amazon
// shows is our available quantity minus units sold on any marketplace but not yet deducted, minus a safety buffer,
// never below zero. With it off Amazon has its own numbers (channels/channel-stock.ts). Only SKUs that Amazon reports
// as merchant-fulfilled are pushed, and only when the number changed. Off until the owner enables it; a number typed
// for Amazon goes there in any case.
// What the store took off Amazon goes to 0 once in any case, or it could still be bought there.

export const SETTING_STOCK = 'amazon_stock_push'
export const SETTING_BUFFER = 'amazon_stock_buffer'
// One SKU a call, up to 5 a second (Listings Items): a run stops after this long and the next one goes on.
const RUN_MS = 4 * 60_000
const SLOW_DOWN_TRIES = 3

export { desiredQuantity }

export async function stockSettings(): Promise<{ enabled: boolean; buffer: number }> {
  const [enabled, buffer] = await Promise.all([readSetting(SETTING_STOCK), readSetting(SETTING_BUFFER)])
  return { enabled: enabled === 'true', buffer: Math.max(0, Math.min(1000, Math.round(Number(buffer ?? 0)) || 0)) }
}

export interface StockRow {
  sku: string
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  product_type: string | null
  available: string | null
  reserved: string
  pushed_qty: number | null
  active: boolean
  /** Active, and not set to out of stock in the shop. */
  sellable: boolean
  /** Amazon's own number, while stock validation is off. */
  own: number | null
  typed: boolean
}

/** Our units by SKU with our quantity (or Amazon's own number) and units reserved on any marketplace: the listed,
 *  merchant-fulfilled ones, or those of `skus` whether Amazon has them yet or not. */
export async function stockRows(opts: { skus?: string[]; mode?: StockMode } = {}): Promise<StockRow[]> {
  const own = (opts.mode ?? (await channelStockMode())) === 'own'
  const rows = await queryMany<StockRow>(
    `WITH cat AS (
       SELECT sv.sku, p.id AS product_id, v.id AS variant_id, sv.id AS sub_variant_id, sv.inventory_quantity AS qty,
              (COALESCE(p.is_active, true) AND COALESCE(v.is_active, true) AND COALESCE(sv.is_active, true)) AS active, sv.stock_status
         FROM product_sub_variants sv JOIN product_variants v ON v.id = sv.variant_id JOIN products p ON p.id = v.product_id
        WHERE NOT COALESCE(p.is_digital, false) AND sv.sku IS NOT NULL
       UNION ALL
       SELECT v.sku, p.id, v.id, NULL, v.inventory_quantity, (COALESCE(p.is_active, true) AND COALESCE(v.is_active, true)), v.stock_status
         FROM product_variants v JOIN products p ON p.id = v.product_id
        WHERE NOT COALESCE(p.is_digital, false) AND v.sku IS NOT NULL
       UNION ALL
       SELECT p.sku, p.id, NULL, NULL, p.inventory_quantity, COALESCE(p.is_active, true), p.stock_status FROM products p
        WHERE NOT COALESCE(p.is_digital, false) AND p.sku IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.is_active)
     ),
     reserved AS (
       SELECT i.product_id, i.variant_id, i.sub_variant_id, count(*) AS units FROM marketplace_order_items i JOIN marketplace_orders o ON o.id = i.marketplace_order_id
        WHERE o.status IN ('created', 'accepted', 'packed', 'ready_to_dispatch') AND o.stock_state IN ('none', 'short')
          AND o.logistics <> 'fba' AND i.product_id IS NOT NULL AND COALESCE(i.status, '') NOT IN ('cancelled', 'rejected', 'returned')
        GROUP BY 1, 2, 3
     ),
     own AS (${ownStockSql("s.channel = 'amazon' AND $1::boolean")})
     SELECT DISTINCT ON (cat.sku) cat.sku, cat.product_id, cat.variant_id, cat.sub_variant_id, l.summaries->0->>'productType' AS product_type, cat.qty AS available,
            COALESCE(r.units, 0) AS reserved, s.pushed_qty, cat.active,
            (cat.active AND COALESCE(cat.stock_status, '') <> 'Out of Stock') AS sellable, n.own, COALESCE(n.typed, false) AS typed
       FROM cat
       LEFT JOIN amazon_listing_status l ON l.sku = cat.sku
       LEFT JOIN reserved r ON r.product_id = cat.product_id AND r.variant_id IS NOT DISTINCT FROM cat.variant_id AND r.sub_variant_id IS NOT DISTINCT FROM cat.sub_variant_id
       LEFT JOIN own n ON n.product_id = cat.product_id AND n.variant_id IS NOT DISTINCT FROM cat.variant_id AND n.sub_variant_id IS NOT DISTINCT FROM cat.sub_variant_id
       LEFT JOIN amazon_inventory_state s ON s.sku = cat.sku
      WHERE CASE WHEN $2::text[] IS NULL THEN l.summaries->0->>'fulfillmentChannel' = 'DEFAULT' ELSE cat.sku = ANY($2::text[]) END
      ORDER BY cat.sku, cat.sub_variant_id NULLS LAST, cat.variant_id NULLS LAST`,
    [own, opts.skus ?? null]
  )
  return own ? rows : rows.map(r => ({ ...r, own: null, typed: false }))
}

/** What Amazon should show for a row; a unit without an own number starts with the one our inventory gives now. */
async function wanted(rows: StockRow[], mode: StockMode, buffer: number): Promise<Map<string, number>> {
  const ours = (r: StockRow) => !r.sellable ? 0 : desiredQuantity(r.available == null ? null : Number(r.available), Number(r.reserved), buffer)
  if (mode === 'own') {
    const fresh = rows.filter(r => r.own == null && r.active)
    for (const r of fresh) r.own = ours(r)
    await startOwnStock('amazon', fresh.map(r => ({ ...r, quantity: r.own! })))
  }
  return new Map(rows.map(r => [r.sku, mode === 'inventory' ? ours(r) : r.active ? r.own ?? 0 : 0]))
}

/** The quantities a listing goes to Amazon with, so that sending a product never brings back another number. */
export async function listingQuantities(skus: string[]): Promise<Map<string, number>> {
  if (!skus.length) return new Map()
  const [mode, { buffer }] = await Promise.all([channelStockMode(), stockSettings()])
  return wanted(await stockRows({ skus, mode }), mode, buffer)
}

/** Whether our numbers go to Amazon at all: the owner turned it on, or typed a number for it. */
export async function stockOn(): Promise<boolean> {
  return (await stockSettings()).enabled || ((await channelStockMode()) === 'own' && (await hasTypedStock('amazon')))
}

/** Whether a stock run has anything to do: the owner turned it on, or something taken off Amazon can still be bought there. */
export async function stockDue(): Promise<boolean> {
  return (await stockOn()) || (await stillOnSale()).length > 0
}

/** One SKU's number; waits when Amazon says it is too fast. merge, not replace: the SKU's own handling time stays. */
async function patchQuantity(sku: string, productType: string, quantity: number): Promise<any> {
  for (let tries = 1; ; tries++) {
    try {
      return await patchListingsItem(sku, productType, [{ op: 'merge', path: '/attributes/fulfillment_availability', value: [{ fulfillment_channel_code: 'DEFAULT', quantity }] }])
    } catch (e: any) {
      if (e?.status !== 429 || tries >= SLOW_DOWN_TRIES) throw e
      await new Promise(r => setTimeout(r, Math.min(30, Number(e.retryAfter) || tries) * 1000))
    }
  }
}

/** `products`: only these, for a number just typed. */
export async function pushAmazonStock(products?: string[]): Promise<RunResult> {
  return withChannelLock('amazon', 'amazon_stock', 'stock', async ({ step }) => {
    const [mode, { enabled, buffer }] = await Promise.all([channelStockMode(), stockSettings()])
    const unlisted = await unlistedOnAmazon(products)
    const zero = new Set(unlisted.filter(r => r.takenOff).map(r => r.sku))
    const waiting = new Set(unlisted.filter(r => !r.takenOff).map(r => r.sku))
    const tracked = enabled || mode === 'own' ? (await stockRows({ mode })).filter(r => !waiting.has(r.sku) && (enabled || r.typed) && (!products || products.includes(r.product_id))) : []
    const numbers = await wanted(tracked.filter(r => !zero.has(r.sku)), mode, buffer)
    const known = new Set(tracked.map(r => r.sku))
    const none = (r: StockRow) => zero.has(r.sku) || !numbers.get(r.sku)
    // What can't be sold goes first, then what was typed: a run stops after a while.
    const rows: StockRow[] = [
      ...unlisted.filter(r => zero.has(r.sku) && r.mfn && r.pushed_qty !== 0 && !known.has(r.sku)).map(r => ({ ...r, sub_variant_id: null, available: null, reserved: '0', active: false, sellable: false, own: null, typed: false })),
      ...tracked.sort((a, b) => Number(none(b)) - Number(none(a)) || Number(b.typed) - Number(a.typed)),
    ]
    const until = Date.now() + RUN_MS
    for (const r of rows) {
      const want = numbers.get(r.sku) ?? 0
      await query(
        `INSERT INTO amazon_inventory_state (sku, product_id, variant_id, our_available, reserved, updated_at) VALUES ($1,$2,$3,$4,$5,now())
         ON CONFLICT (sku) DO UPDATE SET product_id = EXCLUDED.product_id, variant_id = EXCLUDED.variant_id,
           our_available = EXCLUDED.our_available, reserved = EXCLUDED.reserved, updated_at = now()`,
        [r.sku, r.product_id, r.variant_id, r.available, Number(r.reserved)]
      )
      if (AMAZON_PUSH_DISABLED || r.pushed_qty === want || !r.product_type || Date.now() > until) continue
      await step('pushed', async () => {
        try {
          const res = await patchQuantity(r.sku, r.product_type!, want)
          const problems = submissionProblems(res)
          if (problems.length) throw new Error(problems.join('; '))
          await query(`UPDATE amazon_inventory_state SET pushed_qty = $2, pushed_at = now(), push_error = NULL WHERE sku = $1`, [r.sku, want])
          return 1
        } catch (e) {
          await query(`UPDATE amazon_inventory_state SET push_error = $2 WHERE sku = $1`, [r.sku, errorText(e)])
          throw e
        }
      })
    }
  })
}

/** Amazon's own quantity per SKU, recorded by the listing status refresh for drift checks. */
export async function recordAmazonQuantities(items: any[]): Promise<void> {
  for (const item of items) {
    const fa = (item?.fulfillmentAvailability ?? []).find((f: any) => f?.fulfillmentChannelCode === 'DEFAULT')
    if (!item?.sku || fa?.quantity == null) continue
    await query(
      `INSERT INTO amazon_inventory_state (sku, amazon_quantity, amazon_checked_at) VALUES ($1, $2, now())
       ON CONFLICT (sku) DO UPDATE SET amazon_quantity = EXCLUDED.amazon_quantity, amazon_checked_at = now()`,
      [item.sku, Number(fa.quantity)]
    )
  }
}

export async function loadStock() {
  const [settings, mode, on, rows] = await Promise.all([
    stockSettings(),
    channelStockMode(),
    stockOn(),
    queryMany<any>(
      `SELECT s.*, l.title FROM amazon_inventory_state s LEFT JOIN amazon_listing_status l ON l.sku = s.sku ORDER BY (s.push_error IS NOT NULL) DESC, l.title LIMIT 2000`
    ),
  ])
  return { settings, mode, on, pushDisabled: AMAZON_PUSH_DISABLED, rows }
}
