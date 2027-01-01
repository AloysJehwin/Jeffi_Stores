import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { runChange, type ChangeOutcome } from './change-log'
import { unitsSql, type ChoiceTarget } from './product-choice'
import { productChannel, type ProductChannel } from './product-channels'
import type { ChangeActor } from './types'

// Where a sales channel's stock number comes from. With stock validation on (Site Controls › Orders) it is our inventory,
// the same for every channel. With it off nothing is counted here, so each channel keeps a number of its own per product,
// option or sub-option (channel_stock): what the store typed, less what the channel sold since. It is worked out, never
// counted down, so an event that comes twice changes nothing and a cancelled order gives its units back.

export type StockMode = 'inventory' | 'own'

export const MAX_CHANNEL_STOCK = 999_999

export async function channelStockMode(): Promise<StockMode> {
  // Read here first: the flags count a failed read as "on", and a run would send the inventory over typed numbers.
  const row = await queryOne<{ value: string }>(`SELECT value FROM site_settings WHERE key = 'feature_inventory_validation_enabled'`)
  if (row?.value === 'false') return 'own'
  return (await getFeatureFlags()).inventoryValidationEnabled ? 'inventory' : 'own'
}

const ZERO = `'00000000-0000-0000-0000-000000000000'::uuid`
const ON_UNIT = `(channel, product_id, COALESCE(variant_id, ${ZERO}), COALESCE(sub_variant_id, ${ZERO}))`

/** SQL: a channel's own numbers as product_id, variant_id, sub_variant_id, own, typed. `where` narrows channel_stock `s`. */
export const ownStockSql = (where: string) => `
  SELECT s.product_id, s.variant_id, s.sub_variant_id, s.typed,
         GREATEST(0, s.quantity - (
           SELECT count(*) FROM marketplace_order_items i JOIN marketplace_orders o ON o.id = i.marketplace_order_id
            WHERE i.product_id = s.product_id AND i.variant_id IS NOT DISTINCT FROM s.variant_id AND i.sub_variant_id IS NOT DISTINCT FROM s.sub_variant_id
              AND o.channel = s.channel AND COALESCE(o.placed_at, o.created_at) > s.set_at AND o.logistics <> 'fba'
              AND o.status NOT IN ('cancelled', 'rejected') AND COALESCE(i.status, '') NOT IN ('cancelled', 'rejected')
         ))::int AS own
    FROM channel_stock s WHERE ${where}`

export interface StockUnit {
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
}

export const unitOf = (u: StockUnit) => `${u.product_id}:${u.variant_id ?? ''}:${u.sub_variant_id ?? ''}`

/** The first own number of units without one; a number that is there stays. */
export async function startOwnStock(channel: string, rows: (StockUnit & { quantity: number })[]): Promise<void> {
  if (!rows.length) return
  await query(
    `INSERT INTO channel_stock (channel, product_id, variant_id, sub_variant_id, quantity)
     SELECT $1, r.product_id, r.variant_id, r.sub_variant_id, LEAST(GREATEST(r.quantity, 0), ${MAX_CHANNEL_STOCK})
       FROM jsonb_to_recordset($2::jsonb) AS r(product_id uuid, variant_id uuid, sub_variant_id uuid, quantity int)
     ON CONFLICT ${ON_UNIT} DO NOTHING`,
    [channel, JSON.stringify(rows.map(({ product_id, variant_id, sub_variant_id, quantity }) => ({ product_id, variant_id, sub_variant_id, quantity })))]
  )
}

/** The own numbers of some products on a channel, by unitOf(). */
export async function ownNumbers(channel: string, productIds: string[]): Promise<Map<string, number>> {
  if (!productIds.length) return new Map()
  const rows = await queryMany<StockUnit & { own: number }>(ownStockSql('s.channel = $1 AND s.product_id = ANY($2::uuid[])'), [channel, productIds])
  return new Map(rows.map(r => [unitOf(r), Number(r.own)]))
}

/** Somebody typed a number for this channel. */
export async function hasTypedStock(channel: string): Promise<boolean> {
  return !!(await queryOne(`SELECT 1 FROM channel_stock WHERE channel = $1 AND typed LIMIT 1`, [channel]))
}

/** Listings on the sales channels that take a stock number of ours. */
export async function countChannelListings(): Promise<number> {
  const row = await queryOne<{ n: number }>(
    `SELECT (SELECT count(*) FROM marketplace_listings WHERE status IN ('mapped', 'submitted', 'live'))::int
          + (SELECT count(*) FROM amazon_listing_status WHERE summaries->0->>'fulfillmentChannel' = 'DEFAULT')::int AS n`
  )
  return row?.n ?? 0
}

// ── Typing a number ─────────────────────────────────────────────────────────

/** SQL: the units of the target: `product_id, variant_id, sub_variant_id, name`. */
function targetUnits(channel: ProductChannel, target: ChoiceTarget): { sql: string; params: unknown[] } {
  const u = unitsSql(channel)
  const units = `SELECT p.id AS product_id, p.name, x.variant_id, x.sub_variant_id
        FROM products p CROSS JOIN LATERAL (SELECT ${u.variantId} AS variant_id, ${u.subVariantId} AS sub_variant_id FROM ${u.from}) x
       WHERE NOT COALESCE(p.is_draft, false) AND NOT COALESCE(p.is_digital, false)`
  if ('units' in target)
    return {
      sql: `${units} AND EXISTS (SELECT 1 FROM jsonb_to_recordset($1::jsonb) AS k(p uuid, v uuid, s uuid)
              WHERE k.p = p.id AND k.v = x.variant_id AND (k.s IS NULL OR k.s = x.sub_variant_id))`,
      params: [JSON.stringify(target.units.map(r => ({ p: r.productId, v: r.variantId, s: r.subVariantId ?? null })))],
    }
  const picked = 'query' in target ? target.query : { sql: 'SELECT unnest($1::uuid[])', params: [target.productIds] }
  return { sql: `${units} AND p.id IN (${picked.sql})`, params: picked.params }
}

export interface StockSaved {
  /** Units that carry the number now. */
  saved: number
  products: number
}

/** Types a channel's own number for products or options; each of their units gets it. */
export async function setChannelStock(channel: ProductChannel, target: ChoiceTarget, quantity: number, actor: ChangeActor): Promise<ChangeOutcome<StockSaved>> {
  const t = targetUnits(channel, target)
  const n = t.params.length
  const what = await queryOne<{ units: number; products: number; name: string | null; id: string | null }>(
    `SELECT count(*)::int AS units, count(DISTINCT product_id)::int AS products, min(name) AS name, min(product_id::text) AS id FROM (${t.sql}) t`,
    t.params
  )
  const one = what?.products === 1
  return runChange(
    {
      channel,
      action: 'stock.set',
      entityType: 'product',
      entityId: one ? what!.id : null,
      summary: `${one ? what!.name : `${what?.products ?? 0} products`}: stock on ${productChannel(channel).name} set to ${quantity}`,
      after: { quantity, units: what?.units ?? 0 },
      validate: async () => ((await channelStockMode()) === 'own' ? [] : ['Stock validation is on, so this number comes from your inventory.']),
      apply: async () => {
        await query(
          `INSERT INTO channel_stock (channel, product_id, variant_id, sub_variant_id, quantity, typed, set_at, set_by)
           SELECT DISTINCT $${n + 1}::varchar, product_id, variant_id, sub_variant_id, $${n + 2}::int, true, now(), $${n + 3}::text FROM (${t.sql}) t
           ON CONFLICT ${ON_UNIT} DO UPDATE SET quantity = EXCLUDED.quantity, typed = true, set_at = now(), set_by = EXCLUDED.set_by`,
          [...t.params, channel, quantity, actor.email]
        )
        return { saved: what?.units ?? 0, products: what?.products ?? 0 }
      },
    },
    actor,
    false
  )
}
