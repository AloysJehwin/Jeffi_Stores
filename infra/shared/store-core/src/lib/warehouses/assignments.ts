import 'server-only'
import { buildWhere, type FilterQuery } from '@jeffi/list-filters'
import { PRODUCTS_ENTITY } from '@/lib/filters/entities/products'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { recomputeOpenOrders } from './routing'

// Which warehouse holds which product (or variant): product_warehouses.

export interface Grain {
  productId: string
  variantId?: string | null
  subVariantId?: string | null
}

export interface AssignmentRow {
  id: string | null
  warehouse_id: string | null
  warehouse_code: string | null
  warehouse_name: string | null
  product_id: string
  variant_id: string | null
  product_name: string
  sku: string | null
  variant_name: string | null
  is_primary: boolean
  stock_quantity: number | null
}

const NIL = `'00000000-0000-0000-0000-000000000000'::uuid`
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Picker ids ('product:<id>', 'variant:<id>') or bare product ids to grains; variants resolve to their product. */
export async function resolveRefs(refs: string[]): Promise<Grain[]> {
  const out: Grain[] = []
  const variantIds: string[] = []
  for (const ref of refs) {
    const [kind, id] = ref.includes(':') ? ref.split(':') : ['product', ref]
    if (!UUID.test(id ?? '')) continue
    if (kind === 'product') out.push({ productId: id })
    else if (kind === 'variant') variantIds.push(id)
  }
  if (variantIds.length) {
    const rows = await queryMany<{ id: string; product_id: string }>(`SELECT id, product_id FROM product_variants WHERE id = ANY($1::uuid[])`, [variantIds])
    for (const r of rows) out.push({ productId: r.product_id, variantId: r.id })
  }
  return out
}

/** The products list's filters (search, category, brand, attributes) as extra conditions on p. */
function productFilter(filters: FilterQuery | undefined, params: unknown[]): string | null {
  if (!filters) return null
  const w = buildWhere(PRODUCTS_ENTITY, filters, params.length + 1, { base: false })
  if (!w.where) return null
  params.push(...w.params)
  return w.where.replace(/^\s*WHERE\s+/i, '')
}

export async function listAssignments(opts: { search?: string; filters?: FilterQuery; warehouseId?: string | null; unassigned?: boolean; page?: number; pageSize?: number }) {
  const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 25))
  const page = Math.max(1, opts.page ?? 1)
  const offset = (page - 1) * pageSize
  const params: unknown[] = []
  const search = opts.search?.trim()
  const like = (cols: string[]) => {
    params.push(`%${search}%`)
    return `(${cols.map(c => `${c} ILIKE $${params.length}`).join(' OR ')})`
  }
  if (opts.unassigned) {
    const where = [`p.is_active`, `NOT EXISTS (SELECT 1 FROM product_warehouses pw WHERE pw.product_id = p.id)`]
    if (search) where.push(like(['p.name', 'p.sku']))
    const f = productFilter(opts.filters, params)
    if (f) where.push(f)
    const w = where.join(' AND ')
    const [rows, total] = await Promise.all([
      queryMany<AssignmentRow>(
        `SELECT NULL::uuid AS id, NULL::uuid AS warehouse_id, NULL AS warehouse_code, NULL AS warehouse_name, p.id AS product_id, NULL::uuid AS variant_id,
                p.name AS product_name, p.sku, NULL AS variant_name, false AS is_primary, NULL::int AS stock_quantity
           FROM products p WHERE ${w} ORDER BY p.name LIMIT ${pageSize} OFFSET ${offset}`,
        params
      ),
      queryOne<{ n: number }>(`SELECT COUNT(*)::int AS n FROM products p WHERE ${w}`, params),
    ])
    return { rows, total: total?.n ?? 0, page, pageSize }
  }
  const where: string[] = []
  if (opts.warehouseId) {
    params.push(opts.warehouseId)
    where.push(`pw.warehouse_id = $${params.length}`)
  }
  if (search) where.push(like(['p.name', 'p.sku', 'pv.sku', 'pv.variant_name']))
  const f = productFilter(opts.filters, params)
  if (f) where.push(f)
  const w = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const from = `FROM product_warehouses pw JOIN warehouses wh ON wh.id = pw.warehouse_id JOIN products p ON p.id = pw.product_id
                LEFT JOIN product_variants pv ON pv.id = pw.variant_id ${w}`
  const [rows, total] = await Promise.all([
    queryMany<AssignmentRow>(
      `SELECT pw.id, pw.warehouse_id, wh.code AS warehouse_code, wh.name AS warehouse_name, pw.product_id, pw.variant_id,
              p.name AS product_name, COALESCE(pv.sku, p.sku) AS sku, pv.variant_name, pw.is_primary, pw.stock_quantity::float8 AS stock_quantity
         ${from} ORDER BY p.name, pv.variant_name NULLS FIRST, wh.name LIMIT ${pageSize} OFFSET ${offset}`,
      params
    ),
    queryOne<{ n: number }>(`SELECT COUNT(*)::int AS n ${from}`, params),
  ])
  return { rows, total: total?.n ?? 0, page, pageSize }
}

async function clearOtherPrimaries(keep: string, g: Grain) {
  await query(
    `UPDATE product_warehouses SET is_primary = false, updated_at = NOW()
      WHERE product_id = $1 AND COALESCE(variant_id, ${NIL}) = COALESCE($2::uuid, ${NIL}) AND warehouse_id <> $3 AND is_primary`,
    [g.productId, g.variantId ?? null, keep]
  )
}

export async function bulkAssign(grains: Grain[], warehouseId: string, opts: { primary?: boolean; stock?: number | null } = {}): Promise<number> {
  const wh = await queryOne<{ id: string }>(`SELECT id FROM warehouses WHERE id = $1`, [warehouseId])
  if (!wh) throw new Error('Warehouse not found')
  let n = 0
  for (const g of grains) {
    const r = await query(
      `INSERT INTO product_warehouses (warehouse_id, product_id, variant_id, sub_variant_id, is_primary, stock_quantity)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (warehouse_id, product_id, COALESCE(variant_id, ${NIL}), COALESCE(sub_variant_id, ${NIL}))
       DO UPDATE SET is_primary = EXCLUDED.is_primary OR product_warehouses.is_primary,
                     stock_quantity = COALESCE(EXCLUDED.stock_quantity, product_warehouses.stock_quantity), updated_at = NOW()`,
      [warehouseId, g.productId, g.variantId ?? null, g.subVariantId ?? null, !!opts.primary, opts.stock ?? null]
    )
    n += r.rowCount ?? 0
    if (opts.primary) await clearOtherPrimaries(warehouseId, g)
  }
  await recomputeOpenOrders().catch(() => {})
  return n
}

export async function unassign(ids: string[]): Promise<number> {
  const r = await query(`DELETE FROM product_warehouses WHERE id = ANY($1::uuid[])`, [ids])
  await recomputeOpenOrders().catch(() => {})
  return r.rowCount ?? 0
}

export async function updateAssignment(id: string, patch: { stock_quantity?: number | null; is_primary?: boolean }): Promise<boolean> {
  const row = await queryOne<{ warehouse_id: string; product_id: string; variant_id: string | null }>(
    `SELECT warehouse_id, product_id, variant_id FROM product_warehouses WHERE id = $1`,
    [id]
  )
  if (!row) return false
  if ('stock_quantity' in patch) await query(`UPDATE product_warehouses SET stock_quantity = $2, updated_at = NOW() WHERE id = $1`, [id, patch.stock_quantity ?? null])
  if (patch.is_primary !== undefined) {
    await query(`UPDATE product_warehouses SET is_primary = $2, updated_at = NOW() WHERE id = $1`, [id, patch.is_primary])
    if (patch.is_primary) await clearOtherPrimaries(row.warehouse_id, { productId: row.product_id, variantId: row.variant_id })
  }
  await recomputeOpenOrders().catch(() => {})
  return true
}
