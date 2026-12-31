// A supplier's catalogue: its latest live product_suppliers row per leaf, with stock, stock on order and
// recent sales for the PO form, and the writes that keep one live row per leaf (a new price is a new row).
import type { PoolClient } from 'pg'
import { DEFAULT_CURRENCY } from '@jeffi/i18n'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { unitDefaultOrderSql, unitScopeSql } from '@jeffi/api-contracts/src/selling-units'
import { editedPrice, supplierCostSql } from '@jeffi/api-contracts/src/list-price'
import { num, reorderAdvice } from './reorder'
import { costFollowsSupplier, supplierCost } from './supplier-cost'

export const CATALOGUE_DAYS = 30
const OPEN = `('draft', 'sent', 'partial')`
const NIL = '00000000-0000-0000-0000-000000000000'

/** The same leaf in two sets keyed as a link is: by the leaf alone, variant_id NULL under a sub-variant. PO lines and
 *  stock movements keep the parent variant there, so their sets drop it. */
export const sameLeafSql = (a: string, b: string) => `${a}.product_id = ${b}.product_id
      AND ${a}.variant_id IS NOT DISTINCT FROM ${b}.variant_id AND ${a}.sub_variant_id IS NOT DISTINCT FROM ${b}.sub_variant_id`

/** The note a purchase order writes on a link it made or priced (document-service, po/list.ts). */
export const ORDER_NOTE = 'Auto-synced from PO '
const byOrder = (x: string) => `(${x}.source IS NULL AND NOT ${x}.is_preferred AND COALESCE(${x}.notes, '') LIKE '${ORDER_NOTE}%')`

/** The link `ps` is on its supplier's list. One a person took off stays off, also when a purchase order writes it
 *  again, until a person adds it. */
export const onListSql = (ps: string) => `NOT EXISTS (
    SELECT 1 FROM product_suppliers gone
    WHERE gone.supplier_id = ${ps}.supplier_id AND ${sameLeafSql('gone', ps)} AND gone.removed_at IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM product_suppliers back
        WHERE back.supplier_id = gone.supplier_id AND ${sameLeafSql('back', 'gone')}
          AND back.created_at > gone.removed_at AND NOT ${byOrder('back')}))`

/** Recent sales and stock on order of the links in the CTE `c`. */
export const CATALOGUE_CTES = `
sales AS (
  SELECT it.product_id, CASE WHEN it.sub_variant_id IS NULL THEN it.variant_id END AS variant_id, it.sub_variant_id,
         SUM(-it.quantity_change) AS qty
  FROM inventory_transactions it
  WHERE it.transaction_type IN ('sale', 'return') AND it.created_at >= NOW() - INTERVAL '${CATALOGUE_DAYS} days'
    AND it.product_id IN (SELECT product_id FROM c)
  GROUP BY 1, 2, 3
),
inbound AS (
  SELECT poi.product_id, CASE WHEN poi.sub_variant_id IS NULL THEN poi.variant_id END AS variant_id, poi.sub_variant_id,
         SUM(GREATEST(poi.quantity - COALESCE(poi.quantity_received, 0), 0)) AS due
  FROM purchase_order_items poi JOIN purchase_orders po ON po.id = poi.po_id
  WHERE po.status IN ${OPEN} AND poi.product_id IN (SELECT product_id FROM c)
  GROUP BY 1, 2, 3
)`

/** One level's selling price without tax, for a COALESCE from the sub-option up; `col` holds the price as shoppers see it. */
export const sellPriceSql = (alias: string, col = 'price') =>
  `NULLIF(${alias}.price_ex_gst, 0), ROUND(NULLIF(${alias}.${col}, 0) / (1 + COALESCE(p.gst_percentage, 0) / 100.0), 2)`

/** The columns catalogueRow() reads, and the joins they need. */
export const CATALOGUE_FIELDS = `c.id, c.product_id, c.variant_id, c.sub_variant_id, COALESCE(c.variant_id, sv.variant_id) AS line_variant_id,
       p.name AS product_name, pv.variant_name, sv.sub_variant_name,
       COALESCE(sv.sku, pv.sku, p.sku) AS sku, c.supplier_sku,
       ${supplierCostSql('c')} AS unit_cost, c.list_price, c.discount_pct, c.currency, c.gst_inclusive, c.moq, c.lead_time_days, c.is_preferred,
       c.purchase_unit, c.purchase_unit_factor, c.effective_date::text AS effective_date, c.notes,
       COALESCE(p.gst_percentage, 0) AS gst, p.hsn_code, COALESCE(sv.mrp, pv.mrp, p.mrp, 0) AS mrp,
       COALESCE(${sellPriceSql('sv')}, ${sellPriceSql('pv')}, ${sellPriceSql('p', 'base_price')}) AS sell_price,
       COALESCE(su.display_label, su.unit) AS sell_unit_label, su.dimension AS sell_unit_dimension,
       CASE WHEN c.sub_variant_id IS NOT NULL THEN COALESCE(sv.inventory_quantity, 0)
            WHEN c.variant_id IS NOT NULL THEN COALESCE(pv.inventory_quantity, 0)
            ELSE COALESCE(p.inventory_quantity, 0) END AS stock,
       COALESCE(i.due, 0) AS inbound, COALESCE(s.qty, 0) AS sold,
       (p.is_active AND COALESCE(pv.is_active, TRUE) AND COALESCE(sv.is_active, TRUE)) AS live`
export const CATALOGUE_FROM = `FROM c
JOIN products p ON p.id = c.product_id
LEFT JOIN product_sub_variants sv ON sv.id = c.sub_variant_id
LEFT JOIN product_variants pv ON pv.id = COALESCE(c.variant_id, sv.variant_id)
LEFT JOIN sales s ON ${sameLeafSql('s', 'c')}
LEFT JOIN inbound i ON ${sameLeafSql('i', 'c')}
LEFT JOIN LATERAL (
  SELECT pu.unit, pu.display_label, pu.dimension FROM product_units pu
   WHERE ${unitScopeSql('pu', 'c.product_id', 'COALESCE(c.variant_id, sv.variant_id)', 'c.sub_variant_id')}
   ORDER BY ${unitDefaultOrderSql('pu')} LIMIT 1) su ON TRUE`

/** $1 supplier, $2 ILIKE pattern or null, $3 one link id or null. */
export const CATALOGUE_SQL = `
WITH c AS (
  SELECT DISTINCT ON (ps.product_id, ps.variant_id, ps.sub_variant_id) ps.*
  FROM product_suppliers ps
  WHERE ps.supplier_id = $1 AND ps.is_active = TRUE AND ${onListSql('ps')}
  ORDER BY ps.product_id, ps.variant_id, ps.sub_variant_id, ps.effective_date DESC, ps.created_at DESC
),${CATALOGUE_CTES}
SELECT ${CATALOGUE_FIELDS}
${CATALOGUE_FROM}
WHERE ($2::text IS NULL OR p.name ILIKE $2 OR pv.variant_name ILIKE $2 OR sv.sub_variant_name ILIKE $2
       OR COALESCE(sv.sku, pv.sku, p.sku) ILIKE $2 OR c.supplier_sku ILIKE $2)
  AND ($3::uuid IS NULL OR c.id = $3::uuid)
ORDER BY p.name, pv.variant_name NULLS FIRST, sv.sub_variant_name NULLS FIRST
LIMIT 1000`

export type CatalogueRow = {
  id: string
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  /** The variant a PO line stores: the parent under a sub-variant. */
  line_variant_id: string | null
  product_name: string
  variant_name: string | null
  sub_variant_name: string | null
  sku: string | null
  supplier_sku: string | null
  unit_cost: number
  /** The supplier's catalogue price without tax and its discount on it; null when only the buying price is known. */
  list_price: number | null
  discount_pct: number | null
  currency: string
  gst_inclusive: boolean
  moq: number | null
  lead_time_days: number | null
  is_preferred: boolean
  purchase_unit: string | null
  purchase_unit_factor: number
  effective_date: string | null
  notes: string | null
  gst: number
  hsn_code: string | null
  mrp: number
  /** What it sells for, per piece and without tax; null: no price yet. */
  sell_price: number | null
  sell_unit_label: string | null
  sell_unit_dimension: string | null
  stock: number
  inbound: number
  sold: number
  live: boolean
  /** Reorder suggestion in purchase units, or null when stock covers the lead time. */
  suggested_qty: number | null
  days_of_cover: number | null
}

const str = (v: unknown) => (v == null || v === '' ? null : String(v))
const optNum = (v: unknown) => (v == null || v === '' ? null : num(v))

export function catalogueRow(r: Record<string, unknown>): CatalogueRow {
  const factor = num(r.purchase_unit_factor) || 1
  const stock = num(r.stock)
  const inbound = num(r.inbound)
  const sold = num(r.sold)
  // Cover counts stock already on order, as the reorder overview does.
  const advice = reorderAdvice(
    { qty: stock + inbound, sold, lead_time_days: r.lead_time_days, moq: r.moq, purchase_unit_factor: factor },
    CATALOGUE_DAYS
  )
  return {
    id: String(r.id),
    product_id: String(r.product_id),
    variant_id: str(r.variant_id),
    sub_variant_id: str(r.sub_variant_id),
    line_variant_id: str(r.line_variant_id),
    product_name: String(r.product_name ?? ''),
    variant_name: str(r.variant_name),
    sub_variant_name: str(r.sub_variant_name),
    sku: str(r.sku),
    supplier_sku: str(r.supplier_sku),
    unit_cost: num(r.unit_cost),
    list_price: optNum(r.list_price),
    discount_pct: optNum(r.discount_pct),
    currency: String(r.currency || DEFAULT_CURRENCY),
    gst_inclusive: r.gst_inclusive === true,
    moq: optNum(r.moq),
    lead_time_days: optNum(r.lead_time_days),
    is_preferred: r.is_preferred === true,
    purchase_unit: str(r.purchase_unit),
    purchase_unit_factor: factor,
    effective_date: str(r.effective_date),
    notes: str(r.notes),
    gst: num(r.gst),
    hsn_code: str(r.hsn_code),
    mrp: num(r.mrp),
    sell_price: optNum(r.sell_price),
    sell_unit_label: str(r.sell_unit_label),
    sell_unit_dimension: str(r.sell_unit_dimension),
    stock,
    inbound,
    sold,
    live: r.live !== false,
    suggested_qty: advice ? Math.max(1, Math.ceil(advice.suggestedQty / factor)) : null,
    days_of_cover: advice ? Math.round(advice.daysOfCover * 10) / 10 : null,
  }
}

export interface Leaf {
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
}

export interface LinkFields {
  unit_cost: number
  list_price: number | null
  discount_pct: number | null
  gst_inclusive: boolean
  purchase_unit: string | null
  purchase_unit_factor: number
  moq: number | null
  lead_time_days: number | null
  is_preferred: boolean
  notes: string | null
  supplier_sku: string | null
}

export interface LinkRow extends Leaf, LinkFields {
  id: string
  supplier_id: string
}

export const LINK_COLUMNS = `id, product_id, variant_id, sub_variant_id, supplier_id, unit_cost, list_price, discount_pct, gst_inclusive, purchase_unit,
  purchase_unit_factor, moq, lead_time_days, is_preferred, notes, supplier_sku`

export const DEFAULT_LINK: Omit<LinkFields, 'unit_cost'> = {
  list_price: null,
  discount_pct: null,
  gst_inclusive: false,
  purchase_unit: null,
  purchase_unit_factor: 1,
  moq: null,
  lead_time_days: null,
  is_preferred: false,
  notes: null,
  supplier_sku: null,
}

const text = (v: unknown, max: number) => {
  const s = v == null ? '' : String(v).trim()
  return s ? s.slice(0, max) : null
}

/** The link fields a body sets, checked. Absent keys stay absent; `error` names the first bad field. */
export function linkPatch(body: Record<string, unknown>): { patch: Partial<LinkFields>; error?: string } {
  const patch: Partial<LinkFields> = {}
  const has = (k: string) => body[k] !== undefined
  const number = (k: 'unit_cost' | 'list_price' | 'discount_pct' | 'purchase_unit_factor' | 'moq' | 'lead_time_days', nullable: boolean) => {
    const v = body[k]
    if (v === null || v === '') return nullable ? null : undefined
    const n = Number(typeof v === 'string' ? v.replace(k === 'discount_pct' ? /[%\s]/g : /[₹,\s]/g, '') : v)
    if (!Number.isFinite(n) || n < 0) return undefined
    if (k === 'list_price') return n > 0 ? Math.round(n * 10000) / 10000 : null
    if (k === 'discount_pct') return n <= 100 ? n : undefined
    if (k === 'purchase_unit_factor' && n <= 0) return undefined
    if (k === 'lead_time_days' && !Number.isInteger(n)) return undefined
    return k === 'unit_cost' ? Math.round(n * 100) / 100 : n
  }
  for (const k of ['unit_cost', 'list_price', 'discount_pct', 'purchase_unit_factor', 'moq', 'lead_time_days'] as const) {
    if (!has(k)) continue
    const n = number(k, k !== 'unit_cost' && k !== 'purchase_unit_factor')
    if (n === undefined) return { patch, error: k }
    Object.assign(patch, { [k]: n })
  }
  if (has('gst_inclusive')) patch.gst_inclusive = body.gst_inclusive === true
  if (has('is_preferred')) patch.is_preferred = body.is_preferred === true
  if (has('purchase_unit')) patch.purchase_unit = text(body.purchase_unit, 50)
  if (has('notes')) patch.notes = text(body.notes, 500)
  if (has('supplier_sku')) patch.supplier_sku = text(body.supplier_sku, 100)
  return { patch }
}

/** A patch whose price fields agree: the buying price worked out from the list price (editedPrice). Null: not a price. */
export function pricedPatch(cur: LinkRow | null, patch: Partial<LinkFields>): Partial<LinkFields> | null {
  if (patch.unit_cost === undefined && patch.list_price === undefined && patch.discount_pct === undefined && !patch.gst_inclusive) return patch
  const price = editedPrice(cur ?? { unit_cost: null }, patch)
  return price && { ...patch, ...price }
}

/** The supplier's live link at a leaf, if it is on the list. */
export async function liveLink(client: PoolClient, supplierId: string, leaf: Leaf): Promise<LinkRow | null> {
  const r = await client.query(
    `SELECT ${LINK_COLUMNS} FROM product_suppliers ps
     WHERE product_id = $1 AND variant_id IS NOT DISTINCT FROM $2::uuid AND sub_variant_id IS NOT DISTINCT FROM $3::uuid
       AND supplier_id = $4 AND is_active = TRUE AND ${onListSql('ps')}
     ORDER BY effective_date DESC, created_at DESC LIMIT 1`,
    [leaf.product_id, leaf.variant_id, leaf.sub_variant_id, supplierId]
  )
  return r.rows[0] ?? null
}

async function clearPreferred(client: PoolClient, leaf: Leaf, exceptId: string) {
  await client.query(
    `UPDATE product_suppliers SET is_preferred = false, updated_at = NOW()
     WHERE product_id = $1 AND is_preferred = true AND id <> $4::uuid
       AND variant_id IS NOT DISTINCT FROM $2::uuid AND sub_variant_id IS NOT DISTINCT FROM $3::uuid`,
    [leaf.product_id, leaf.variant_id, leaf.sub_variant_id, exceptId]
  )
}

// The leaf's supplier_id cache follows its preferred link, as a product publish leaves it
// (products.supplier_id is the product leaf's preferred supplier).
async function cacheLeafSupplier(client: PoolClient, leaf: Leaf, supplierId: string, preferred: boolean) {
  const [table, id] = leaf.sub_variant_id
    ? ['product_sub_variants', leaf.sub_variant_id]
    : leaf.variant_id
      ? ['product_variants', leaf.variant_id]
      : ['products', leaf.product_id]
  if (preferred) await client.query(`UPDATE ${table} SET supplier_id = $2, updated_at = NOW() WHERE id = $1`, [id, supplierId])
  else
    await client.query(`UPDATE ${table} SET supplier_id = NULL, updated_at = NOW() WHERE id = $1 AND supplier_id = $2`, [
      id,
      supplierId,
    ])
}

/** How a link came about; one a purchase order made has none. */
export type LinkSource = 'manual' | 'price_list'

/** A new link at a leaf this supplier has none of on its list. */
export async function addLink(client: PoolClient, supplierId: string, leaf: Leaf, f: LinkFields, source: LinkSource = 'manual'): Promise<string> {
  const costBefore = await supplierCost(client, leaf)
  if (f.is_preferred) await clearPreferred(client, leaf, NIL)
  // One taken off the list may be live again through a purchase order: the new link takes its place.
  await client.query(
    `UPDATE product_suppliers SET is_active = false, is_preferred = false, updated_at = NOW()
     WHERE supplier_id = $1 AND product_id = $2 AND variant_id IS NOT DISTINCT FROM $3::uuid
       AND sub_variant_id IS NOT DISTINCT FROM $4::uuid AND is_active = TRUE`,
    [supplierId, leaf.product_id, leaf.variant_id, leaf.sub_variant_id]
  )
  // A new link is priced in the store's currency.
  const { currency } = await getStoreRegion().catch(() => INDIA_REGION)
  const r = await client.query(
    `INSERT INTO product_suppliers
       (product_id, variant_id, sub_variant_id, supplier_id, unit_cost, currency, gst_inclusive, moq, lead_time_days,
        is_preferred, notes, purchase_unit, purchase_unit_factor, supplier_sku, source, list_price, discount_pct)
     VALUES ($1, $2, $3, $4, $5, $14, $6, $7, $8, $9, $10, $11, $12, $13, $15, $16, $17)
     RETURNING id`,
    [
      leaf.product_id, leaf.variant_id, leaf.sub_variant_id, supplierId, f.unit_cost, f.gst_inclusive, f.moq,
      f.lead_time_days, f.is_preferred, f.notes, f.purchase_unit, f.purchase_unit_factor, f.supplier_sku, currency, source,
      f.list_price, f.discount_pct,
    ]
  )
  await costFollowsSupplier(client, leaf, costBefore)
  if (f.is_preferred) await cacheLeafSupplier(client, leaf, supplierId, true)
  return r.rows[0].id
}

const NUMERIC = new Set<keyof LinkFields>(['unit_cost', 'list_price', 'discount_pct', 'purchase_unit_factor', 'moq', 'lead_time_days'])
const FLAGS = new Set<keyof LinkFields>(['gst_inclusive', 'is_preferred'])
const norm = (k: keyof LinkFields, v: unknown) => (FLAGS.has(k) ? v === true : v == null ? null : NUMERIC.has(k) ? Number(v) : v)

/** Fields of a patch that differ from the link. */
export function changedFields(cur: LinkRow, patch: Partial<LinkFields>): (keyof LinkFields)[] {
  return (Object.keys(patch) as (keyof LinkFields)[]).filter(k => norm(k, cur[k]) !== norm(k, patch[k]))
}

/** Edits a live link; `patch` comes from pricedPatch. A new price is a new dated row (the price history); the rest is changed in place. */
export async function saveLink(client: PoolClient, cur: LinkRow, patch: Partial<LinkFields>): Promise<{ id: string; newRow: boolean }> {
  const next: LinkFields = { ...DEFAULT_LINK, ...cur, ...patch, unit_cost: patch.unit_cost ?? Number(cur.unit_cost) }
  const preferredChanged = patch.is_preferred !== undefined && patch.is_preferred !== cur.is_preferred
  if (next.is_preferred && preferredChanged) await clearPreferred(client, cur, cur.id)
  const priceChanged = patch.unit_cost !== undefined && Number(cur.unit_cost) !== patch.unit_cost
  const costMoves = priceChanged || preferredChanged
  const costBefore = costMoves ? await supplierCost(client, cur) : null
  let id = cur.id
  if (priceChanged) {
    await client.query(`UPDATE product_suppliers SET is_active = false, is_preferred = false, updated_at = NOW() WHERE id = $1`, [cur.id])
    const r = await client.query(
      `INSERT INTO product_suppliers
         (product_id, variant_id, sub_variant_id, supplier_id, unit_cost, currency, gst_inclusive, moq, lead_time_days,
          is_preferred, notes, purchase_unit, purchase_unit_factor, supplier_sku, source, list_price, discount_pct)
       SELECT product_id, variant_id, sub_variant_id, supplier_id, $2, currency, $3, $4, $5, $6, $7, $8, $9, $10, source, $11, $12
       FROM product_suppliers WHERE id = $1
       RETURNING id`,
      [
        cur.id, next.unit_cost, next.gst_inclusive, next.moq, next.lead_time_days, next.is_preferred, next.notes,
        next.purchase_unit, next.purchase_unit_factor, next.supplier_sku, next.list_price, next.discount_pct,
      ]
    )
    id = r.rows[0].id
  } else {
    await client.query(
      `UPDATE product_suppliers
         SET gst_inclusive = $2, moq = $3, lead_time_days = $4, is_preferred = $5, notes = $6,
             purchase_unit = $7, purchase_unit_factor = $8, supplier_sku = $9, list_price = $10, discount_pct = $11, updated_at = NOW()
       WHERE id = $1`,
      [
        cur.id, next.gst_inclusive, next.moq, next.lead_time_days, next.is_preferred, next.notes, next.purchase_unit,
        next.purchase_unit_factor, next.supplier_sku, next.list_price, next.discount_pct,
      ]
    )
  }
  if (preferredChanged) await cacheLeafSupplier(client, cur, cur.supplier_id, next.is_preferred)
  if (costMoves) await costFollowsSupplier(client, cur, costBefore)
  return { id, newRow: priceChanged }
}

/** Takes a product off the supplier's list; its rows stay as the price history. */
export async function removeLink(client: PoolClient, cur: Leaf & Pick<LinkRow, 'supplier_id' | 'is_preferred'>) {
  await client.query(
    `UPDATE product_suppliers SET is_active = false, is_preferred = false, removed_at = NOW(), updated_at = NOW()
     WHERE supplier_id = $1 AND product_id = $2 AND variant_id IS NOT DISTINCT FROM $3::uuid
       AND sub_variant_id IS NOT DISTINCT FROM $4::uuid AND is_active = TRUE`,
    [cur.supplier_id, cur.product_id, cur.variant_id, cur.sub_variant_id]
  )
  if (cur.is_preferred) await cacheLeafSupplier(client, cur, cur.supplier_id, false)
}
