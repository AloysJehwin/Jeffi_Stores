import { buildWhere, type FilterQuery } from '@jeffi/list-filters'
import { channelProductsEntity } from '@/lib/filters/entities/channel-products'
import { filterContext } from '@/lib/filters/run'
import { productListOrder } from '@/lib/queries/catalog'
import { OPTION_ORDER_SQL, SUB_OPTION_ORDER_SQL } from '@/lib/queries/shared'
import { queryCount, queryMany, queryOne } from '@/lib/shared/db'
import { desiredQuantity, stockBuffer } from '@/lib/marketplace/stock-number'
import { isOrderChannel } from '@/lib/marketplace/types'
import { channelStockMode, ownNumbers, unitOf, type StockMode } from './channel-stock'
import { newProductsRule, type ChoiceTarget, type Moved, type NewProductsRule } from './product-choice'
import { isGatedChannel, requiresApproval } from './brand-approvals'
import { PRODUCT_STATES, productChannel, type ProductChannel, type ProductState } from './product-channels'
import { heldBack, takesInactive } from './product-ready'
import { SELLABLE, standingSql, unitStatesSql } from './product-state'

// The products of a sales channel as its console lists them: what the store lists there, what became of it, and why
// something isn't there. Counted in what the channel sells one by one, which is an option where a product has some.

export interface ChannelUnit {
  variant_id: string | null
  sub_variant_id: string | null
  option: string | null
  sub_option: string | null
  sku: string | null
  price: number | null
  stock: number | null
  stock_status: string | null
  listed: boolean
  /** Null for what isn't listed, and where the channel doesn't tell. */
  state: ProductState | null
  /** Why it is a problem there or can't go there. */
  reason: string | null
  /** Not listed any more, and still on sale there. */
  still: boolean
  /** The channel stores and ships it itself. */
  theirs: boolean
  /** The number the channel gets; null for what isn't listed or isn't ours to count, and on feeds without numbers. */
  listed_stock: number | null
}

export interface ChannelProduct {
  id: string
  name: string
  sku: string | null
  brand: string | null
  category: string | null
  image: string | null
  active: boolean
  price: number | null
  /** The dearest option's price, where they differ. */
  price_to: number | null
  stock: number | null
  stock_status: string | null
  /** Options and sub-options the channel sells one by one; 0 for a product without. */
  options: number
  /** How many of it are listed: options, or the product itself. */
  listed: number
  states: Partial<Record<ProductState, number>>
  reason: string | null
  still: number
  theirs: number
  /** Of `still`: what the channel stores and ships, so that it stays on sale. */
  kept: number
  listed_stock: number | null
}

interface ProductRow {
  id: string
  name: string
  sku: string | null
  brand: string | null
  category: string | null
  image: string | null
  active: boolean
  stock_status: string | null
  units: (Omit<ChannelUnit, 'price' | 'stock' | 'still' | 'listed_stock'> & { price: string | number | null; stock: string | number | null; on_sale: boolean })[]
}

const num = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

/** The number a sales channel gets for each unit (marketplace/stock.ts), by unitOf(); null for the feeds. */
async function listedNumbers(channel: ProductChannel, rows: ProductRow[]): Promise<Map<string, number> | null> {
  if (!isOrderChannel(channel)) return null
  const ids = rows.map(r => r.id)
  const [own, buffer, held] = await Promise.all([
    channelStockMode().then(mode => (mode === 'own' ? ownNumbers(channel, ids) : null)),
    stockBuffer(channel),
    queryMany<{ product_id: string; variant_id: string | null; sub_variant_id: string | null; units: string }>(
      `SELECT i.product_id, i.variant_id, i.sub_variant_id, count(*) AS units FROM marketplace_order_items i JOIN marketplace_orders o ON o.id = i.marketplace_order_id
        WHERE i.product_id = ANY($1::uuid[]) AND o.status IN ('created', 'accepted', 'packed', 'ready_to_dispatch') AND o.stock_state IN ('none', 'short')
          AND o.logistics <> 'fba' AND COALESCE(i.status, '') NOT IN ('cancelled', 'rejected', 'returned')
        GROUP BY 1, 2, 3`,
      [ids]
    ),
  ])
  const reserved = new Map(held.map(h => [unitOf(h), Number(h.units)]))
  return new Map(
    rows.flatMap(r =>
      r.units.map((x): [string, number] => {
        const key = unitOf({ product_id: r.id, ...x })
        const mine = own?.get(key)
        if (mine !== undefined) return [key, r.active ? mine : 0]
        return [key, desiredQuantity(num(x.stock), reserved.get(key) ?? 0, buffer, r.active && x.stock_status !== 'Out of Stock')]
      })
    )
  )
}

/** The products with their options, in the order of the ids. */
async function loadProducts(channel: ProductChannel, ids: string[]): Promise<{ product: ChannelProduct; units: ChannelUnit[] }[]> {
  if (!ids.length) return []
  const u = unitStatesSql(channel)
  const { subOptions } = productChannel(channel)
  const order = `${OPTION_ORDER_SQL.replace(/\bpv\./g, 'v.')}, v.id${subOptions ? `, ${SUB_OPTION_ORDER_SQL}, sv.id` : ''}`
  const rows = await queryMany<ProductRow>(
    `SELECT p.id::text, p.name, p.sku, COALESCE(p.is_active, true) AS active, p.stock_status, b.name AS brand, c.name AS category, x.units,
            (SELECT COALESCE(pi.thumbnail_url, pi.image_url) FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC NULLS LAST, pi.display_order NULLS LAST LIMIT 1) AS image
       FROM products p
       LEFT JOIN brands b ON b.id = p.brand_id
       LEFT JOIN categories c ON c.id = p.category_id
       CROSS JOIN LATERAL (
         SELECT json_agg(json_build_object(
                  'variant_id', ${u.variantId}, 'sub_variant_id', ${u.subVariantId}, 'option', v.variant_name, 'sub_option', ${subOptions ? 'sv.sub_variant_name' : 'NULL'},
                  'sku', ${u.sku}, 'price', ${u.price}, 'stock', ${u.own('inventory_quantity')}, 'stock_status', ${u.own('stock_status')},
                  'listed', ${u.listed}, 'state', ${u.state}, 'reason', ${u.reason}, 'on_sale', ${u.onSale}, 'theirs', ${u.theirs}
                ) ORDER BY ${order}) AS units
           FROM ${u.from}
       ) x
      WHERE p.id = ANY($1::uuid[])
      ORDER BY array_position($1::uuid[], p.id)`,
    [ids]
  )
  const missing = rows.filter(r => (r.active || takesInactive(channel)) && r.units.some(x => x.listed && !x.state))
  const held = await heldBack(channel, missing.map(r => r.id))
  const { silent } = productChannel(channel)
  const numbers = await listedNumbers(channel, rows)

  return rows.map(r => {
    const units = r.units.map(({ on_sale, ...x }): ChannelUnit => {
      const listed_stock = x.listed && !x.theirs ? numbers?.get(unitOf({ product_id: r.id, ...x })) ?? null : null
      const seen = { ...x, price: num(x.price), stock: num(x.stock), still: !x.listed && (on_sale || x.theirs), listed_stock }
      if (!x.listed || silent) return { ...seen, state: null, reason: null }
      if (x.state) return { ...seen, reason: x.state === 'problem' ? x.reason : null }
      const why = held.get(r.id)?.(x.variant_id, x.sub_variant_id) ?? null
      const off = !r.active && !takesInactive(channel)
      return { ...seen, state: why || off ? 'blocked' : 'not_sent', reason: why }
    })
    const prices = units.flatMap(x => x.price ?? [])
    const stock = units.flatMap(x => x.stock ?? [])
    const there = units.flatMap(x => x.listed_stock ?? [])
    const count = (is: (x: ChannelUnit) => boolean) => units.filter(is).length
    const { units: _, ...product } = r
    return {
      units,
      product: {
        ...product,
        price: prices.length ? Math.min(...prices) : null,
        price_to: prices.length && Math.max(...prices) > Math.min(...prices) ? Math.max(...prices) : null,
        stock: stock.length ? stock.reduce((a, b) => a + b, 0) : null,
        options: count(x => !!x.variant_id),
        listed: count(x => x.listed),
        states: Object.fromEntries(PRODUCT_STATES.map(s => [s, count(x => x.state === s)]).filter(([, n]) => n)),
        reason: (units.find(x => x.state === 'problem' && x.reason) ?? units.find(x => x.reason))?.reason ?? null,
        still: count(x => x.still),
        theirs: count(x => x.theirs),
        kept: count(x => x.still && x.theirs),
        listed_stock: there.length ? there.reduce((a, b) => a + b, 0) : null,
      },
    }
  })
}

export interface ListPage {
  sort?: string
  dir?: string
  page: number
  pageSize: number
}

/** One page of the channel's products, filtered and sorted as the Products page is. */
export async function channelProducts(channel: ProductChannel, q: FilterQuery, by: ListPage): Promise<{ rows: ChannelProduct[]; total: number }> {
  const entity = channelProductsEntity(channel)
  const w = buildWhere(entity, q, 1, { ctx: await filterContext(entity, q) })
  const order = productListOrder({ search: q.search, sort: by.sort, dir: by.dir }, w.nextIdx)
  const n = w.nextIdx + order.params.length
  const [ids, total] = await Promise.all([
    queryMany<{ id: string }>(
      `SELECT p.id::text FROM products p
         LEFT JOIN categories c ON p.category_id = c.id
         LEFT JOIN categories pc ON c.parent_category_id = pc.id
         LEFT JOIN brands b ON p.brand_id = b.id
       ${w.where} ${order.orderBy} LIMIT $${n} OFFSET $${n + 1}`,
      [...w.params, ...order.params, by.pageSize, (by.page - 1) * by.pageSize]
    ),
    queryCount(`SELECT COUNT(*) FROM products p ${w.where}`, w.params),
  ])
  return { rows: (await loadProducts(channel, ids.map(r => r.id))).map(r => r.product), total }
}

/** One product with its options; null when the channel can't sell it. */
export async function channelProduct(channel: ProductChannel, id: string): Promise<{ product: ChannelProduct; units: ChannelUnit[] } | null> {
  const ok = await queryOne(`SELECT 1 FROM products p WHERE p.id = $1 AND ${SELLABLE.join(' AND ')}`, [id])
  return ok ? (await loadProducts(channel, [id]))[0] ?? null : null
}

/** Every product the list's filters match, for a choice made for all of them; with what earlier choices `moved` out. */
export async function filterTarget(channel: ProductChannel, q: FilterQuery, moved: Moved[] = []): Promise<{ query: { sql: string; params: unknown[] } }> {
  const entity = channelProductsEntity(channel)
  const w = buildWhere(entity, q, 1, { ctx: await filterContext(entity, q) })
  const at = w.params.length + 1
  const also = moved.map((_, i) => ` UNION SELECT product_id FROM channel_products WHERE channel = $${at + 2 * i} AND updated_at = $${at + 2 * i + 1}::timestamptz`)
  return { query: { sql: `SELECT p.id FROM products p ${w.where}${also.join('')}`, params: [...w.params, ...moved.flatMap(m => [m.channel, m.batch])] } }
}

/** The products such a choice names. */
export async function targetIds(target: Exclude<ChoiceTarget, { units: unknown }>): Promise<string[]> {
  if ('productIds' in target) return target.productIds
  return (await queryMany<{ id: string }>(`SELECT t.id::text FROM (${target.query.sql}) t`, target.query.params)).map(r => r.id)
}

export interface ProductsSummary {
  products: number
  chosen: number
  /** Products with something live, with a problem, or waiting to be sent; the same product may be in several. */
  live: number
  problem: number
  waiting: number
  rule: NewProductsRule
  undecided: number
  /** Where the channel's stock numbers come from; null for the feeds. */
  stock: StockMode | null
}

export async function productsSummary(channel: ProductChannel): Promise<ProductsSummary> {
  const [row, rule, stock] = await Promise.all([
    queryOne<Omit<ProductsSummary, 'rule' | 'undecided' | 'stock'>>(
      `SELECT count(*)::int AS products, count(*) FILTER (WHERE s.listed > 0)::int AS chosen, count(*) FILTER (WHERE s.live > 0)::int AS live,
              count(*) FILTER (WHERE s.problem > 0)::int AS problem,
              count(*) FILTER (WHERE s.missing > 0${takesInactive(channel) ? '' : ' AND COALESCE(p.is_active, true)'})::int AS waiting
         FROM products p CROSS JOIN LATERAL ${standingSql(channel)} s
        WHERE ${SELLABLE.join(' AND ')}`
    ),
    newProductsRule(channel),
    isOrderChannel(channel) ? channelStockMode() : null,
  ])
  return { products: 0, chosen: 0, live: 0, problem: 0, waiting: 0, ...row, ...rule, stock }
}

/** Of these products, those a brand the channel doesn't take keeps back (brand-approvals.ts): they are never sent there. */
export async function brandHeldCount(channel: ProductChannel, productIds: string[]): Promise<number> {
  if (!isGatedChannel(channel) || !productIds.length) return 0
  const row = await queryOne<{ held: number }>(
    `SELECT count(*)::int AS held
       FROM products p LEFT JOIN channel_brand_approvals a ON a.channel = $2 AND a.brand_id = p.brand_id
      WHERE p.id = ANY($1::uuid[]) AND p.brand_id IS NOT NULL
        AND (a.status IN ('pending', 'not_approved') OR (a.status IS NULL AND $3::boolean))`,
    [productIds, channel, requiresApproval(channel)]
  )
  return row?.held ?? 0
}

/** What taking products off a channel would hit there: the numbers of the question before it. */
export async function onSaleThere(channel: ProductChannel, target: Exclude<ChoiceTarget, { units: unknown }>): Promise<{ products: number; there: number; theirs: number }> {
  const picked = 'query' in target ? target.query : { sql: 'SELECT unnest($1::uuid[])', params: [target.productIds] }
  const row = await queryOne<{ products: number; there: number; theirs: number }>(
    `SELECT count(*)::int AS products, count(*) FILTER (WHERE s.live + s.sent > 0)::int AS there,
            count(*) FILTER (WHERE s.theirs > s.kept)::int AS theirs
       FROM products p CROSS JOIN LATERAL ${standingSql(channel)} s
      WHERE p.id IN (${picked.sql})`,
    picked.params
  )
  return row ?? { products: 0, there: 0, theirs: 0 }
}
