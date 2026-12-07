import { getTranslations } from 'next-intl/server'
import { snapshotColumns, type Db, type RowSnapshot, type SnapshotColumns } from '@/lib/catalog/controls-log'
import { ALLOWED_GST_RATES } from '@/lib/catalog/product-validation'
import { ALL_COMPUTED, SYNC_COLUMNS, applyStockLevels, parseStockLevels, physicalProductIds } from '@/lib/catalog/stock-controls'
import { stockFollowsInventory } from '@/lib/orders/placement'
import { PACKAGE_TYPE_LABELS } from '@/lib/shipping/shipping'

// Controls operations whose rollback is "write every snapshotted column back" (the older ones live in route.ts).
// Table and column names below are constants; request values only ever go in as parameters.

type Result = { updated: number; snapshot: RowSnapshot; logValue: unknown }
type Kind = 'bool' | 'int' | 'date' | 'text'
interface FieldOp {
  column: string
  kind: Kind
  clearable?: boolean
  min?: number
  options?: string[]
}

const FIELD_OPS: Record<string, FieldOp> = {
  set_moq: { column: 'moq', kind: 'int', clearable: true, min: 1 },
  set_extra_delivery_days: { column: 'extra_delivery_days', kind: 'int' },
  set_return_window_days: { column: 'return_window_days', kind: 'int', clearable: true },
  set_lead_time_days: { column: 'lead_time_days', kind: 'int', clearable: true },
  set_cod_allowed: { column: 'is_cod_allowed', kind: 'bool' },
  set_fragile: { column: 'fragile', kind: 'bool' },
  set_hazardous: { column: 'hazardous', kind: 'bool' },
  set_flammable: { column: 'flammable', kind: 'bool' },
  set_oversized: { column: 'is_oversized', kind: 'bool' },
  set_launch_date: { column: 'launch_date', kind: 'date', clearable: true },
  set_discontinue_date: { column: 'discontinue_date', kind: 'date', clearable: true },
  set_warranty_type: { column: 'warranty_type', kind: 'text', clearable: true, options: ['manufacturer', 'seller'] },
  set_replacement_policy: { column: 'replacement_policy', kind: 'text', clearable: true },
}

const PACKAGE_COLUMNS = ['weight_grams', 'length_cm', 'breadth_cm', 'height_cm', 'package_type']
const DECLARATION_COLUMNS = [
  'manufacturer_name', 'manufacturer_address', 'packer_name', 'packer_address', 'importer_name', 'importer_address', 'consumer_care',
]

const STATUS_COLUMNS: SnapshotColumns = { products: ['stock_status'], variants: ['stock_status'], subs: ['stock_status'] }
const OTHER_OPS = [
  'set_stock_sync', 'set_stock_status', 'set_low_stock_threshold', 'set_category', 'set_brand', 'set_gst_percentage',
  'set_package', 'set_declarations',
]

export const BULK_OPS = new Set([...Object.keys(FIELD_OPS), ...OTHER_OPS])

async function fail(key: string, values?: Record<string, string>): Promise<never> {
  const t = await getTranslations('admin.core')
  // i18n-keys: admin.core.api.controls.bulk.*
  throw new Error(t(`api.controls.bulk.${key}`, values))
}

const text = (v: unknown) => (v == null ? '' : String(v).trim())

async function parseField(op: FieldOp, value: unknown): Promise<unknown> {
  if (op.kind === 'bool') {
    if (text(value) !== 'true' && text(value) !== 'false') return fail('invalidValue')
    return text(value) === 'true'
  }
  const s = text(value)
  if (!s) return op.clearable ? null : fail('invalidValue')
  if (op.kind === 'int') {
    const n = Number(s)
    return Number.isInteger(n) && n >= (op.min ?? 0) ? n : fail('invalidValue')
  }
  if (op.kind === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : fail('invalidValue')
  return !op.options || op.options.includes(s) ? s : fail('invalidValue')
}

async function setProducts(db: Db, ids: string[], fields: Record<string, unknown>) {
  const cols = Object.keys(fields)
  const sets = cols.map((c, i) => `${c} = $${i + 2}`).join(', ')
  await db.query(`UPDATE products SET ${sets}, updated_at = NOW() WHERE id = ANY($1::uuid[])`, [ids, ...cols.map(c => fields[c])])
}

async function stockTargets(db: Db, ids: string[]): Promise<string[]> {
  const targets = await physicalProductIds(db, ids)
  return targets.length ? targets : fail('onlyDigital')
}

async function setStockSync(db: Db, value: any, ids: string[]): Promise<Result> {
  if (typeof value?.enabled !== 'boolean') return fail('invalidValue')
  const levels = parseStockLevels(value, value.enabled ? 'computed' : 'keep')
  if (!levels) return fail('invalidValue')
  if (!value.enabled && (await stockFollowsInventory())) return fail('syncRequired')
  const targets = await stockTargets(db, ids)
  const snapshot = await snapshotColumns(db, targets, SYNC_COLUMNS)
  await setProducts(db, targets, { inventory_sync: value.enabled })
  await applyStockLevels(db, targets, levels)
  return { updated: targets.length, snapshot, logValue: { enabled: value.enabled, ...levels } }
}

async function setStockStatus(db: Db, value: unknown, ids: string[]): Promise<Result> {
  const levels = parseStockLevels(value, 'keep')
  if (!levels) return fail('invalidValue')
  if (Object.values(levels).every(c => c === 'keep')) return fail('nothingToChange')
  const targets = await stockTargets(db, ids)
  const snapshot = await snapshotColumns(db, targets, STATUS_COLUMNS)
  await applyStockLevels(db, targets, levels)
  return { updated: targets.length, snapshot, logValue: levels }
}

async function setThreshold(db: Db, value: unknown, ids: string[]): Promise<Result> {
  const s = text(value)
  const threshold = s ? Number(s) : null
  if (threshold != null && !(Number.isFinite(threshold) && threshold >= 0)) return fail('invalidValue')
  const targets = await stockTargets(db, ids)
  const snapshot = await snapshotColumns(db, targets, { ...STATUS_COLUMNS, products: ['low_stock_threshold', 'stock_status'] })
  await setProducts(db, targets, { low_stock_threshold: threshold })
  const synced = await db.query(`SELECT id FROM products WHERE id = ANY($1::uuid[]) AND inventory_sync`, [targets])
  if (synced.rows.length) await applyStockLevels(db, synced.rows.map(r => r.id), ALL_COMPUTED)
  return { updated: targets.length, snapshot, logValue: threshold }
}

async function setReference(db: Db, kind: 'category' | 'brand', value: unknown, ids: string[]): Promise<Result> {
  const id = text(value) || null
  // A product may have no brand, but always has a category.
  if (!id && kind === 'category') return fail('invalidValue')
  let name: string | null = null
  if (id) {
    const table = kind === 'category' ? 'categories' : 'brands'
    const row = (await db.query(`SELECT name FROM ${table} WHERE id = $1::uuid`, [id])).rows[0]
    if (!row) return fail(kind === 'category' ? 'categoryNotFound' : 'brandNotFound')
    name = row.name
  }
  const column = `${kind}_id`
  const snapshot = await snapshotColumns(db, ids, { products: [column] })
  await setProducts(db, ids, { [column]: id })
  return { updated: ids.length, snapshot, logValue: name }
}

// The ex-GST prices stay; the tax-inclusive ones follow the new rate.
async function setGstRate(db: Db, value: unknown, ids: string[]): Promise<Result> {
  const rate = text(value) ? Number(value) : NaN
  if (!ALLOWED_GST_RATES.includes(rate)) return fail('gstSlab', { rates: ALLOWED_GST_RATES.join(', ') })
  const snapshot = await snapshotColumns(db, ids, {
    products: ['gst_percentage', 'mrp', 'base_price'],
    variants: ['mrp', 'price'],
    subs: ['mrp', 'price'],
  })
  const factor = 1 + rate / 100
  await db.query(
    `UPDATE products SET gst_percentage = $2, mrp = COALESCE(ROUND(mrp_ex_gst * $3::numeric, 2), mrp),
            base_price = COALESCE(ROUND(price_ex_gst * $3::numeric, 2), base_price), updated_at = NOW()
      WHERE id = ANY($1::uuid[])`,
    [ids, rate, factor]
  )
  const child = `mrp = COALESCE(ROUND(mrp_ex_gst * $2::numeric, 2), mrp), price = COALESCE(ROUND(price_ex_gst * $2::numeric, 2), price), updated_at = NOW()`
  await db.query(`UPDATE product_variants SET ${child} WHERE product_id = ANY($1::uuid[])`, [ids, factor])
  await db.query(
    `UPDATE product_sub_variants SET ${child} WHERE variant_id IN (SELECT id FROM product_variants WHERE product_id = ANY($1::uuid[]))`,
    [ids, factor]
  )
  return { updated: ids.length, snapshot, logValue: rate }
}

async function setPackage(db: Db, value: any, ids: string[], inheritToVariants: boolean): Promise<Result> {
  const fields: Record<string, unknown> = {}
  for (const column of PACKAGE_COLUMNS) {
    const s = text(value?.[column])
    if (!s) continue
    if (column === 'package_type') {
      if (!Object.keys(PACKAGE_TYPE_LABELS).includes(s)) return fail('invalidValue')
      fields[column] = s
      continue
    }
    const n = Number(s)
    if (!(n > 0) || (column === 'weight_grams' && !Number.isInteger(n))) return fail('invalidValue')
    fields[column] = n
  }
  const cols = Object.keys(fields)
  if (!cols.length) return fail('noFields')
  const snapshot = await snapshotColumns(db, ids, inheritToVariants ? { products: cols, variants: cols, subs: cols } : { products: cols })
  await setProducts(db, ids, fields)
  if (inheritToVariants) {
    const sets = cols.map((c, i) => `${c} = $${i + 2}`).join(', ')
    const params = [ids, ...cols.map(c => fields[c])]
    await db.query(`UPDATE product_variants SET ${sets}, updated_at = NOW() WHERE product_id = ANY($1::uuid[])`, params)
    await db.query(
      `UPDATE product_sub_variants SET ${sets}, updated_at = NOW() WHERE variant_id IN (SELECT id FROM product_variants WHERE product_id = ANY($1::uuid[]))`,
      params
    )
  }
  return { updated: ids.length, snapshot, logValue: fields }
}

async function setDeclarations(db: Db, value: any, ids: string[]): Promise<Result> {
  const fields = Object.fromEntries(DECLARATION_COLUMNS.map(c => [c, text(value?.[c])]).filter(([, v]) => v))
  const cols = Object.keys(fields)
  if (!cols.length) return fail('noFields')
  const snapshot = await snapshotColumns(db, ids, { products: cols })
  await setProducts(db, ids, fields)
  return { updated: ids.length, snapshot, logValue: fields }
}

export async function applyBulkOp(
  db: Db,
  operation: string,
  value: unknown,
  ids: string[],
  { inheritToVariants }: { inheritToVariants: boolean }
): Promise<Result> {
  switch (operation) {
    case 'set_stock_sync': return setStockSync(db, value, ids)
    case 'set_stock_status': return setStockStatus(db, value, ids)
    case 'set_low_stock_threshold': return setThreshold(db, value, ids)
    case 'set_category': return setReference(db, 'category', value, ids)
    case 'set_brand': return setReference(db, 'brand', value, ids)
    case 'set_gst_percentage': return setGstRate(db, value, ids)
    case 'set_package': return setPackage(db, value, ids, inheritToVariants)
    case 'set_declarations': return setDeclarations(db, value, ids)
  }
  const op = FIELD_OPS[operation]
  const parsed = await parseField(op, value)
  const snapshot = await snapshotColumns(db, ids, { products: [op.column] })
  await setProducts(db, ids, { [op.column]: parsed })
  return { updated: ids.length, snapshot, logValue: parsed }
}
