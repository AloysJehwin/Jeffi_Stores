import { query, queryMany, queryOne } from '@/lib/shared/db'
import { runChange, type ChangeOutcome } from './change-log'
import { productChannel, type ProductChannel } from './product-channels'
import type { ChangeActor } from './types'

// Which products a sales channel lists: the store's second gate, beside its brands (brand-approvals.ts). A choice is made
// for a product, an option or a sub-option, and the nearest one counts. What nobody decided about follows the channel's
// rule for new products: listed by itself (the default), or waiting until it is chosen.

export type NewProductsRule = 'list' | 'wait'

const newProductsKey = (channel: ProductChannel) => `${channel}_new_products`

type Asks = (productId: string, variantId?: string | null, subVariantId?: string | null) => boolean

export interface ProductGate {
  /** Whether the channel lists this product, option or sub-option. */
  allows: Asks
  /** Somebody said it isn't listed there; false for what only waits by the rule for new products. */
  takenOff: Asks
  /** Nothing is left out. */
  all: boolean
}

const keyOf = (productId: string, variantId?: string | null, subVariantId?: string | null) => `${productId}:${variantId ?? ''}:${subVariantId ?? ''}`

/** The channel's gate, for the whole catalogue or only some products. */
export async function loadProductGate(channel: ProductChannel, productIds?: string[]): Promise<ProductGate> {
  // The row without a product is the rule. One read for both: a gate that lost its rule would let everything through.
  const rows = await queryMany<{ product_id: string | null; variant_id: string | null; sub_variant_id: string | null; listed: boolean }>(
    `SELECT product_id::text, variant_id::text, sub_variant_id::text, listed FROM channel_products
      WHERE channel = $1 AND ($2::uuid[] IS NULL OR product_id = ANY($2::uuid[]))
     UNION ALL
     SELECT NULL, NULL, NULL, value IS DISTINCT FROM 'wait' FROM site_settings WHERE key = $3`,
    [channel, productIds ?? null, newProductsKey(channel)]
  )
  const chosen = new Map(rows.filter(r => r.product_id).map(r => [keyOf(r.product_id!, r.variant_id, r.sub_variant_id), r.listed]))
  const newProducts = rows.find(r => !r.product_id)?.listed ?? true
  const decided = (p: string, v?: string | null, s?: string | null) =>
    (s ? chosen.get(keyOf(p, v, s)) : undefined) ?? (v ? chosen.get(keyOf(p, v)) : undefined) ?? chosen.get(keyOf(p))
  return {
    allows: (p, v, s) => decided(p, v, s) ?? newProducts,
    takenOff: (p, v, s) => decided(p, v, s) === false,
    all: newProducts && ![...chosen.values()].includes(false),
  }
}

/** A product row (merchant/product-fetch.ts) with only the options the channel lists; null when it lists none of it. */
export function listedPart<T extends { id: string; has_variants?: boolean | null; product_variants?: any[] | null }>(product: T, gate: ProductGate): T | null {
  const options = product.has_variants ? product.product_variants ?? [] : []
  if (!options.length) return gate.allows(product.id) ? product : null
  const listed = options.filter(v => gate.allows(product.id, v.id))
  if (listed.length === options.length) return product
  return listed.length ? { ...product, product_variants: listed } : null
}

// ── In SQL ──────────────────────────────────────────────────────────────────

/** SQL: whether the channel lists products nobody decided about. */
const ruleSql = (channel: ProductChannel) => `((SELECT st.value FROM site_settings st WHERE st.key = '${newProductsKey(channel)}') IS DISTINCT FROM 'wait')`

/**
 * SQL: what the channel sells of the outer query's product `p`: one row per option (v) or sub-option (sv), or a single
 * row without them. The other fields read such a row. Google and Meta go by the product's "has options" (mapper.ts).
 */
export function unitsSql(channel: ProductChannel) {
  const subs = productChannel(channel).subOptions
  /** A column of the row itself: the sub-option's, the option's or the product's (which may call it by another name). */
  const own = (column: string, ofProduct = column) =>
    `(CASE ${subs ? `WHEN sv.id IS NOT NULL THEN sv.${column} ` : ''}WHEN v.id IS NOT NULL THEN v.${column} ELSE p.${ofProduct} END)`
  return {
    from: `(SELECT 1) one
      LEFT JOIN product_variants v ON v.product_id = p.id AND COALESCE(v.is_active, true)${subs ? '' : ' AND p.has_variants'}
      ${subs ? 'LEFT JOIN product_sub_variants sv ON sv.variant_id = v.id AND COALESCE(sv.is_active, true)' : ''}
      LEFT JOIN channel_products cp ON cp.channel = '${channel}' AND cp.product_id = p.id AND cp.variant_id IS NULL
      LEFT JOIN channel_products cv ON cv.channel = '${channel}' AND cv.variant_id = v.id AND cv.sub_variant_id IS NULL
      ${subs ? `LEFT JOIN channel_products cs ON cs.channel = '${channel}' AND cs.variant_id = v.id AND cs.sub_variant_id = sv.id` : ''}`,
    listed: `COALESCE(${subs ? 'cs.listed, ' : ''}cv.listed, cp.listed, ${ruleSql(channel)})`,
    variantId: 'v.id',
    subVariantId: subs ? 'sv.id' : 'NULL::uuid',
    own,
    sku: own('sku'),
    price: own('price', 'base_price'),
  }
}

/** SQL: true when the channel lists the outer query's product `p`, or at least one of its options. */
export function listedSql(channel: ProductChannel): string {
  const u = unitsSql(channel)
  return `EXISTS (SELECT 1 FROM ${u.from} WHERE ${u.listed})`
}

/** SQL: whether the channel lists one unit, by the ids another query holds it with ("l.product_id", …). */
export const unitListedSql = (channel: ProductChannel, productId: string, variantId: string, subVariantId: string) =>
  `COALESCE((SELECT c.listed FROM channel_products c
      WHERE c.channel = '${channel}' AND c.product_id = ${productId} AND (c.variant_id IS NULL OR c.variant_id = ${variantId})
        AND (c.sub_variant_id IS NULL OR c.sub_variant_id = ${subVariantId})
      ORDER BY c.sub_variant_id NULLS LAST, c.variant_id NULLS LAST LIMIT 1), ${ruleSql(channel)})`

// ── Choosing ────────────────────────────────────────────────────────────────

export interface UnitRef {
  productId: string
  variantId: string
  subVariantId?: string | null
}

/** Products by id, every product a query names (a list's filter), or single options. */
export type ChoiceTarget = { productIds: string[] } | { query: { sql: string; params: unknown[] } } | { units: UnitRef[] }

export interface ChoiceResult {
  /** What the choice was made for: products, or options. */
  chosen: number
  /** Of these, how many were on the other side before. */
  changed: number
  /** Names the changed ones for batchProducts ("Send now"). */
  batch: string
}

/** What an earlier choice changed, by its batch. */
export interface Moved {
  channel: ProductChannel
  batch: string
}

const ZERO = `'00000000-0000-0000-0000-000000000000'::uuid`

/** The statement's first part: `was`, one row per target with whether the choice changes anything there. */
function targetSql(channel: ProductChannel, target: ChoiceTarget, listed: boolean): { sql: string; params: unknown[] } {
  const u = unitsSql(channel)
  const other = `(SELECT bool_or(${u.listed} <> ${listed}) FROM ${u.from}`
  if ('units' in target) {
    const { subOptions } = productChannel(channel)
    // An option brings its sub-options along.
    const whole = new Set(target.units.filter(r => !r.subVariantId).map(r => r.variantId))
    const refs = [...new Map(target.units.map(r => [keyOf(r.productId, r.variantId, r.subVariantId), r])).values()]
      .filter(r => !r.subVariantId || (subOptions && !whole.has(r.variantId)))
    return {
      sql: `WITH was AS (
        SELECT p.id, p.name, k.v AS variant_id, k.s AS sub_variant_id,
               ${other} WHERE v.id = k.v${subOptions ? ' AND (k.s IS NULL OR sv.id = k.s)' : ''}) AS changes
          FROM jsonb_to_recordset($1::jsonb) AS k(p uuid, v uuid, s uuid)
          JOIN products p ON p.id = k.p
          JOIN product_variants o ON o.id = k.v AND o.product_id = k.p
         WHERE k.s IS NULL OR EXISTS (SELECT 1 FROM product_sub_variants x WHERE x.id = k.s AND x.variant_id = k.v))`,
      params: [JSON.stringify(refs.map(r => ({ p: r.productId, v: r.variantId, s: r.subVariantId ?? null })))],
    }
  }
  const picked = 'query' in target ? target.query : { sql: `SELECT unnest($1::uuid[])`, params: [target.productIds] }
  return {
    sql: `WITH was AS (
      SELECT p.id, p.name, NULL::uuid AS variant_id, NULL::uuid AS sub_variant_id, ${other}) AS changes
        FROM products p WHERE NOT COALESCE(p.is_draft, false) AND p.id IN (${picked.sql}))`,
    params: picked.params,
  }
}

async function apply(channel: ProductChannel, target: ChoiceTarget, listed: boolean, by: string | null): Promise<ChoiceResult> {
  const t = targetSql(channel, target, listed)
  const n = t.params.length
  const row = await queryOne<ChoiceResult>(
    `${t.sql},
     -- The options follow the product, and the sub-options their option.
     freed AS (
       DELETE FROM channel_products c USING was
        WHERE c.channel = $${n + 1}::varchar AND c.product_id = was.id
          AND (CASE WHEN was.variant_id IS NULL THEN c.variant_id IS NOT NULL
                    ELSE was.sub_variant_id IS NULL AND c.variant_id = was.variant_id AND c.sub_variant_id IS NOT NULL END)),
     -- Rows the choice changes nothing for keep out of the batch, and stay in the one they are in.
     put AS (
       INSERT INTO channel_products (channel, product_id, variant_id, sub_variant_id, listed, updated_by, updated_at)
       SELECT $${n + 1}::varchar, id, variant_id, sub_variant_id, $${n + 2}, $${n + 3}, CASE WHEN changes THEN now() ELSE now() - interval '1 second' END FROM was
       ON CONFLICT (channel, product_id, COALESCE(variant_id, ${ZERO}), COALESCE(sub_variant_id, ${ZERO}))
         DO UPDATE SET listed = EXCLUDED.listed,
           updated_by = CASE WHEN EXCLUDED.updated_at = now() THEN EXCLUDED.updated_by ELSE channel_products.updated_by END,
           updated_at = CASE WHEN EXCLUDED.updated_at = now() THEN EXCLUDED.updated_at ELSE channel_products.updated_at END
       RETURNING updated_at)
     SELECT count(*)::int AS chosen, count(*) FILTER (WHERE updated_at = now())::int AS changed, now()::text AS batch FROM put`,
    [...t.params, channel, listed, by]
  )
  return row ?? { chosen: 0, changed: 0, batch: '' }
}

/** Puts products or options on a channel, or takes them off; what changes is logged in the channel's change history. */
export async function setListed(channel: ProductChannel, target: ChoiceTarget, listed: boolean, actor: ChangeActor): Promise<ChangeOutcome<ChoiceResult>> {
  const t = targetSql(channel, target, listed)
  const before = await queryOne<{ changed: number; name: string | null; product_id: string | null; products: number }>(
    `${t.sql} SELECT count(*)::int AS changed, min(name) AS name, min(id::text) AS product_id, count(DISTINCT id)::int AS products FROM was WHERE changes`,
    t.params
  )
  const { name } = productChannel(channel)
  const changed = before?.changed ?? 0
  const one = before?.products === 1
  const options = 'units' in target ? `${changed} ${changed === 1 ? 'option' : 'options'}` : null
  const what = [one ? before!.name : `${before?.products ?? 0} products`, options].filter(Boolean).join(', ')
  const spec = {
    channel,
    action: listed ? 'products.list' : 'products.take_off',
    entityType: 'product',
    entityId: one ? before!.product_id : null,
    summary: `${what}: ${listed ? 'listed on' : 'taken off'} ${name}`,
    before: { listed: !listed },
    after: { listed, ...(one ? {} : { products: before?.products ?? 0 }) },
    apply: () => apply(channel, target, listed, actor.email),
  }
  // Nothing moves: the choice is kept (it outlives a change of the rule), but there is nothing to log.
  if (!changed) return { ok: true, preview: false, summary: spec.summary, problems: [], result: await spec.apply() }
  return runChange(spec, actor, false)
}

/**
 * Units somebody linked to a listing the marketplace has already (`linked`: a query of their ids) are chosen by that:
 * under "wait until I choose them" they would otherwise lose their stock there. A decision that exists stays.
 */
export async function chooseLinked(db: { query(sql: string, params: unknown[]): Promise<unknown> }, channel: ProductChannel, linked: string, params: unknown[]): Promise<void> {
  await db.query(
    `INSERT INTO channel_products (channel, product_id, variant_id, sub_variant_id, listed)
     SELECT '${channel}', k.product_id, k.variant_id, k.sub_variant_id, true FROM (${linked}) k
      WHERE NOT ${ruleSql(channel)}
        AND NOT EXISTS (SELECT 1 FROM channel_products c WHERE c.channel = '${channel}' AND c.product_id = k.product_id
              AND (c.variant_id IS NULL OR c.variant_id = k.variant_id) AND (c.sub_variant_id IS NULL OR c.sub_variant_id = k.sub_variant_id))
     ON CONFLICT DO NOTHING`,
    params
  )
}

/** The products a choice changed, by its batch. */
export async function batchProducts(channel: ProductChannel, batch: string): Promise<string[]> {
  const rows = await queryMany<{ id: string }>(`SELECT DISTINCT product_id::text AS id FROM channel_products WHERE channel = $1 AND updated_at = $2::timestamptz`, [channel, batch])
  return rows.map(r => r.id)
}

// ── New products ────────────────────────────────────────────────────────────

const NOT_DECIDED = (channel: ProductChannel) => `NOT COALESCE(p.is_draft, false) AND NOT COALESCE(p.is_digital, false)
  AND NOT EXISTS (SELECT 1 FROM channel_products c WHERE c.channel = '${channel}' AND c.product_id = p.id AND c.variant_id IS NULL)`

/** The channel's rule, and how many products follow it because nobody decided about them. */
export async function newProductsRule(channel: ProductChannel): Promise<{ rule: NewProductsRule; undecided: number }> {
  const row = await queryOne<{ listed: boolean; undecided: number }>(
    `SELECT ${ruleSql(channel)} AS listed, (SELECT count(*)::int FROM products p WHERE ${NOT_DECIDED(channel)}) AS undecided`
  )
  return { rule: row?.listed === false ? 'wait' : 'list', undecided: row?.undecided ?? 0 }
}

/** "Wait until I choose them" is for products to come: the ones that are listed by the old rule are kept as chosen. */
export async function setNewProductsRule(channel: ProductChannel, rule: NewProductsRule, actor: ChangeActor): Promise<ChangeOutcome<NewProductsRule>> {
  const now = await newProductsRule(channel)
  const { name } = productChannel(channel)
  return runChange(
    {
      channel,
      action: 'products.rule',
      entityType: 'setting',
      summary: rule === 'wait' ? `New products wait until they are chosen for ${name}` : `New products are listed on ${name} by themselves`,
      before: { newProducts: now.rule },
      after: { newProducts: rule },
      apply: async () => {
        await query(
          `WITH kept AS (
             INSERT INTO channel_products (channel, product_id, listed, updated_by)
             SELECT $1, p.id, true, $2 FROM products p WHERE $3::boolean AND ${NOT_DECIDED(channel)}
             ON CONFLICT DO NOTHING)
           INSERT INTO site_settings (key, value, updated_at) VALUES ($4, $5, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
          [channel, actor.email, rule === 'wait' && now.rule === 'list', newProductsKey(channel), rule]
        )
        return rule
      },
    },
    actor,
    false
  )
}
