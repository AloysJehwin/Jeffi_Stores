import { query } from '@/lib/shared/db'
import { calculateGST, round2 } from '@/lib/catalog/gst'
import {
  addonChargedPrice,
  addonPriceFor,
  addonQuantity,
  addonTax,
  normaliseAddons,
  offersFor,
  type AddonKind,
  type CoverType,
  type PricedOffer,
  type ProductAddon,
  type ResolvedAddon,
} from './product-addons-shared'
import { unitInForce } from '@jeffi/api-contracts/src/selling-units'

export * from './product-addons-shared'

type Db = { query: (text: string, params?: any[]) => Promise<{ rows: any[] }> }
const pool: Db = { query: (t, p) => query(t, p) as any }

const ADDON_SQL = `
  SELECT a.id, a.product_id, a.kind, a.name, a.description, a.price::float8 AS price, a.gst_rate::float8 AS gst_rate,
         a.hsn_code, a.gst_from_product, a.duration_months, a.cover_type, a.per_unit, a.applies_to_all, a.is_active, a.sort_order,
         p.gst_percentage::float8 AS product_gst_rate, p.hsn_code AS product_hsn_code,
         COALESCE((SELECT json_agg(json_build_object('variant_id', t.variant_id, 'sub_variant_id', t.sub_variant_id,
                                                     'enabled', t.enabled, 'price', t.price::float8))
                     FROM product_addon_targets t WHERE t.addon_id = a.id), '[]'::json) AS targets
    FROM product_addons a
    JOIN products p ON p.id = a.product_id`

/** Every add-on of the product (inactive too), in editor order. */
export async function loadProductAddons(productId: string, opts: { activeOnly?: boolean; db?: Db } = {}): Promise<ProductAddon[]> {
  const r = await (opts.db ?? pool).query(
    `${ADDON_SQL} WHERE a.product_id = $1 ${opts.activeOnly ? 'AND a.is_active' : ''} ORDER BY a.kind, a.sort_order, a.created_at`,
    [productId]
  )
  return r.rows
}

/** product_addons := the staged list, per product. Rows with a known id are kept; targets are replaced. */
export async function applyProductAddonsTx(client: Db, productId: string, staged: unknown): Promise<void> {
  if (!Array.isArray(staged)) return
  const rows = normaliseAddons(staged)
  const own = await client.query(`SELECT id FROM product_addons WHERE product_id = $1`, [productId])
  const ownIds = new Set(own.rows.map(r => String(r.id)))
  const keep = rows.map(r => r.id).filter((id): id is string => !!id && ownIds.has(id))
  await client.query(`DELETE FROM product_addons WHERE product_id = $1 AND id <> ALL($2::uuid[])`, [productId, keep])
  // Targets may only name this product's leaves.
  const leaves = await client.query(
    `SELECT v.id::text AS variant_id, NULL::text AS sub_variant_id FROM product_variants v WHERE v.product_id = $1
     UNION ALL
     SELECT v.id::text, s.id::text FROM product_sub_variants s JOIN product_variants v ON v.id = s.variant_id WHERE v.product_id = $1`,
    [productId]
  )
  const leafKeys = new Set(leaves.rows.map(l => `${l.variant_id}|${l.sub_variant_id}`))
  for (const a of rows) {
    const vals = [a.kind, a.name, a.description, a.price, a.gst_rate, a.hsn_code, a.duration_months, a.cover_type, a.per_unit, a.applies_to_all, a.is_active, a.sort_order ?? 0, a.gst_from_product]
    let id = a.id && ownIds.has(a.id) ? a.id : null
    if (id) {
      await client.query(
        `UPDATE product_addons SET kind = $2, name = $3, description = $4, price = $5, gst_rate = $6, hsn_code = $7,
           duration_months = $8, cover_type = $9, per_unit = $10, applies_to_all = $11, is_active = $12, sort_order = $13,
           gst_from_product = $14, updated_at = NOW()
         WHERE id = $1
           AND (kind, name, description, price, gst_rate, hsn_code, duration_months, cover_type, per_unit, applies_to_all, is_active, sort_order, gst_from_product)
               IS DISTINCT FROM ($2, $3, $4, $5::numeric, $6::numeric, $7, $8::int, $9, $10::boolean, $11::boolean, $12::boolean, $13::int, $14::boolean)`,
        [id, ...vals]
      )
    } else {
      const ins = await client.query(
        `INSERT INTO product_addons (product_id, kind, name, description, price, gst_rate, hsn_code, duration_months, cover_type,
           per_unit, applies_to_all, is_active, sort_order, gst_from_product)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
        [productId, ...vals]
      )
      id = ins.rows[0].id as string
    }
    const targets = a.targets.filter(t => t.variant_id && leafKeys.has(`${t.variant_id}|${t.sub_variant_id}`))
    await client.query(`DELETE FROM product_addon_targets WHERE addon_id = $1`, [id])
    if (targets.length)
      await client.query(
        `INSERT INTO product_addon_targets (addon_id, variant_id, sub_variant_id, enabled, price)
         SELECT $1, t.variant_id, t.sub_variant_id, t.enabled, t.price
           FROM jsonb_to_recordset($2::jsonb) AS t(variant_id uuid, sub_variant_id uuid, enabled boolean, price numeric)`,
        [id, JSON.stringify(targets)]
      )
  }
}

export interface AddonLineInput {
  productId: string
  variantId: string | null
  subVariantId: string | null
  addonIds: string[] | null | undefined
  quantity: number | string
  buyMode?: string | null
}

/**
 * The add-ons each line carries, priced for its leaf. Ids that are inactive, of another product or not
 * offered on the line's variant / sub-variant are dropped, so a stale cart can never be charged for them.
 */
export async function resolveLineAddons(lines: AddonLineInput[], gstEnabled: boolean, db: Db = pool): Promise<ResolvedAddon[][]> {
  const ids = [...new Set(lines.flatMap(l => (Array.isArray(l.addonIds) ? l.addonIds : [])).filter(Boolean).map(String))]
  if (ids.length === 0) return lines.map(() => [])
  const r = await db.query(`${ADDON_SQL} WHERE a.id = ANY($1::uuid[]) AND a.is_active`, [ids])
  const byId = new Map<string, ProductAddon & { product_id: string }>(r.rows.map(a => [String(a.id), a]))
  // A count unit (pcs, box) of the line's set in force is charged per unit like 'unit'; length / weight lines are charged once.
  const measured = lines.filter(l => l.buyMode && l.buyMode !== 'unit')
  const units = measured.length
    ? (
        await db.query(
          `SELECT product_id::text, variant_id::text, sub_variant_id::text, unit, factor::text AS factor, is_base, dimension
             FROM product_units WHERE product_id = ANY($1::uuid[])`,
          [[...new Set(measured.map(l => String(l.productId)))]]
        )
      ).rows
    : []
  return lines.map(l => {
    const own = l.buyMode && l.buyMode !== 'unit' ? units.filter(u => u.product_id === String(l.productId)) : []
    const counted = unitInForce(own, l.variantId, l.subVariantId, l.buyMode)?.dimension === 'count'
    const mode = counted ? 'unit' : l.buyMode
    const out: ResolvedAddon[] = []
    for (const id of new Set((l.addonIds ?? []).map(String))) {
      const a = byId.get(id)
      if (!a || String(a.product_id) !== String(l.productId)) continue
      const price = addonPriceFor(a, l.variantId ?? null, l.subVariantId ?? null)
      if (price == null) continue
      const tax = addonTax(a)
      const gst = tax.gst_rate
      const unit = addonChargedPrice(price, gst, gstEnabled)
      const qty = addonQuantity(a.per_unit, Number(l.quantity), mode)
      out.push({
        addon_id: id,
        kind: a.kind,
        name: a.name,
        description: a.description,
        duration_months: a.duration_months,
        cover_type: a.cover_type,
        hsn_code: tax.hsn_code,
        gst_rate: gst,
        unit_price: unit,
        quantity: qty,
        total: round2(unit * qty),
      })
    }
    // Services first, then warranty, as the editor lists them.
    return out.sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'service' ? -1 : 1))
  })
}

export function addonsTotal(resolved: ResolvedAddon[][]): number {
  return round2(resolved.flat().reduce((s, a) => s + a.total, 0))
}

/** GST inside the add-on totals (0 when GST is off: the charged price is ex-GST). */
export function addonsTax(resolved: ResolvedAddon[][], gstEnabled: boolean): number {
  if (!gstEnabled) return 0
  return round2(resolved.flat().reduce((s, a) => s + calculateGST(a.total, a.gst_rate, false).totalTax, 0))
}

/** Total of the picked add-ons for cart-shaped lines (cart_items rows with addon_ids). */
export async function cartAddonsTotal(
  items: Array<{ product_id: string; variant_id: string | null; sub_variant_id: string | null; addon_ids?: string[] | null; quantity: number | string; buy_mode?: string | null }>,
  gstEnabled: boolean
): Promise<number> {
  return addonsTotal(await resolveLineAddons(items.map(cartLineAddonInput), gstEnabled))
}

/**
 * Each cart line with what it carries (`addons`, priced) and what its leaf offers (`available_addons`,
 * at the price the shopper pays), for the cart and checkout screens.
 */
export async function withCartAddons<T extends {
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  addon_ids?: string[] | null
  quantity: number | string
  buy_mode?: string | null
}>(items: T[], gstEnabled: boolean): Promise<Array<T & { addons: ResolvedAddon[]; available_addons: PricedOffer[] }>> {
  const productIds = [...new Set(items.map(i => String(i.product_id)))]
  const byProduct = new Map<string, ProductAddon[]>()
  if (productIds.length) {
    const r = await pool.query(`${ADDON_SQL} WHERE a.product_id = ANY($1::uuid[]) AND a.is_active ORDER BY a.kind, a.sort_order, a.created_at`, [productIds])
    for (const a of r.rows) byProduct.set(String(a.product_id), [...(byProduct.get(String(a.product_id)) ?? []), a])
  }
  const resolved = items.some(i => i.addon_ids?.length) ? await resolveLineAddons(items.map(cartLineAddonInput), gstEnabled) : items.map(() => [])
  return items.map((i, k) => ({
    ...i,
    addons: resolved[k] ?? [],
    available_addons: offersFor(byProduct.get(String(i.product_id)) ?? [], i.variant_id ?? null, i.sub_variant_id ?? null).map(o => ({
      ...o,
      charged_price: addonChargedPrice(o.price, o.gst_rate, gstEnabled),
    })),
  }))
}

/** Keeps only the ids the leaf offers (inactive / other-product ids dropped). */
export async function offeredAddonIds(productId: string, variantId: string | null, subVariantId: string | null, ids: string[]): Promise<string[]> {
  if (!ids.length) return []
  const [line] = await resolveLineAddons([{ productId, variantId, subVariantId, addonIds: ids, quantity: 1 }], false)
  return (line ?? []).map(a => a.addon_id)
}

export function cartLineAddonInput(i: {
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  addon_ids?: string[] | null
  quantity: number | string
  buy_mode?: string | null
}): AddonLineInput {
  return {
    productId: i.product_id,
    variantId: i.variant_id ?? null,
    subVariantId: i.sub_variant_id ?? null,
    addonIds: i.addon_ids ?? [],
    quantity: i.quantity,
    buyMode: i.buy_mode ?? 'unit',
  }
}

/**
 * Writes the add-on lines of a just-inserted order and adds them to its totals (inside the order's
 * transaction). `lines[k]` belongs to order item `orderItemIds[k]`. Returns what was added.
 */
export async function insertOrderAddons(
  client: Db,
  opts: { orderId: string; orderItemIds: string[]; lines: ResolvedAddon[][]; gstEnabled: boolean; isIgst: boolean }
): Promise<{ amount: number; tax: number }> {
  let amount = 0
  let taxable = 0
  let cgst = 0
  let sgst = 0
  let igst = 0
  let tax = 0
  for (const [k, addons] of opts.lines.entries()) {
    const itemId = opts.orderItemIds[k]
    if (!itemId) continue
    for (const a of addons) {
      const g = opts.gstEnabled ? calculateGST(a.total, a.gst_rate, opts.isIgst) : null
      await client.query(
        `INSERT INTO order_item_addons (order_id, order_item_id, addon_id, kind, name, description, duration_months, cover_type,
           quantity, unit_price, total_price, hsn_code, gst_rate, taxable_amount, cgst_amount, sgst_amount, igst_amount, tax_amount)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
        [
          opts.orderId,
          itemId,
          a.addon_id,
          a.kind,
          a.name,
          a.description,
          a.duration_months,
          a.cover_type,
          a.quantity,
          a.unit_price,
          a.total,
          opts.gstEnabled ? a.hsn_code : null,
          opts.gstEnabled ? a.gst_rate : null,
          g ? g.taxableAmount : a.total,
          g?.cgst ?? 0,
          g?.sgst ?? 0,
          g?.igst ?? 0,
          g?.totalTax ?? 0,
        ]
      )
      amount += a.total
      if (g) {
        taxable += g.taxableAmount
        cgst += g.cgst
        sgst += g.sgst
        igst += g.igst
        tax += g.totalTax
      }
    }
  }
  amount = round2(amount)
  if (amount > 0 || tax > 0) {
    await client.query(
      `UPDATE orders SET addons_amount = addons_amount + $2, total_amount = total_amount + $2,
         tax_amount = COALESCE(tax_amount, 0) + $3,
         taxable_amount = COALESCE(taxable_amount, 0) + $4, cgst_amount = COALESCE(cgst_amount, 0) + $5,
         sgst_amount = COALESCE(sgst_amount, 0) + $6, igst_amount = COALESCE(igst_amount, 0) + $7
       WHERE id = $1`,
      [opts.orderId, amount, round2(tax), opts.gstEnabled ? round2(taxable) : 0, round2(cgst), round2(sgst), round2(igst)]
    )
  }
  return { amount, tax: round2(tax) }
}

export interface OrderAddonRow {
  id: string
  order_id: string
  order_item_id: string
  addon_id: string | null
  kind: AddonKind
  name: string
  description: string | null
  duration_months: number | null
  cover_type: CoverType | null
  quantity: number
  unit_price: number
  total_price: number
  hsn_code: string | null
  gst_rate: number | null
  taxable_amount: number
  cgst_amount: number
  sgst_amount: number
  igst_amount: number
  tax_amount: number
  /** The line it was bought with. */
  product_name: string
  variant_name: string | null
}

/** The add-on lines of one or more orders, oldest line first. */
export async function loadOrderAddons(orderIds: string | string[], db: Db = pool): Promise<OrderAddonRow[]> {
  const ids = Array.isArray(orderIds) ? orderIds : [orderIds]
  if (ids.length === 0) return []
  const r = await db.query(
    `SELECT a.id, a.order_id, a.order_item_id, a.addon_id, a.kind, a.name, a.description, a.duration_months, a.cover_type,
            a.quantity::float8 AS quantity, a.unit_price::float8 AS unit_price, a.total_price::float8 AS total_price,
            a.hsn_code, a.gst_rate::float8 AS gst_rate, a.taxable_amount::float8 AS taxable_amount,
            a.cgst_amount::float8 AS cgst_amount, a.sgst_amount::float8 AS sgst_amount, a.igst_amount::float8 AS igst_amount,
            a.tax_amount::float8 AS tax_amount, oi.product_name, oi.variant_name
       FROM order_item_addons a JOIN order_items oi ON oi.id = a.order_item_id
      WHERE a.order_id = ANY($1::uuid[])
      ORDER BY oi.created_at, a.kind, a.created_at`,
    [ids]
  )
  return r.rows
}

/** Add-on money per order item: refunds pro-rate it with the returned quantity. `withTax` adds a tax that came on top. */
export async function addonTotalsByItem(orderItemIds: string[], { withTax = false }: { withTax?: boolean } = {}, db: Db = pool): Promise<Map<string, number>> {
  if (orderItemIds.length === 0) return new Map()
  const r = await db.query(
    `SELECT order_item_id::text AS id, SUM(total_price${withTax ? ' + tax_amount' : ''})::float8 AS total FROM order_item_addons
      WHERE order_item_id = ANY($1::uuid[]) GROUP BY order_item_id`,
    [orderItemIds]
  )
  return new Map(r.rows.map(x => [String(x.id), Number(x.total) || 0]))
}

/** Line label for invoices and emails: "Installation — for Product - Variant". */
export function addonLineName(a: { kind: AddonKind; name: string; duration_months?: number | null; cover_type?: CoverType | null }, productName: string): string {
  const cover = a.kind === 'warranty' && a.duration_months ? ` (${a.duration_months} months ${a.cover_type === 'guarantee' ? 'guarantee' : 'warranty'})` : ''
  return `${a.name}${cover} — for ${productName}`
}
