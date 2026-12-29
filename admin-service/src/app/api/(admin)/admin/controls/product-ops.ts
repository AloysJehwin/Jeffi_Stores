import { getTranslations } from 'next-intl/server'
import { round2 } from '@/lib/catalog/gst'
import { adminApi } from '@/lib/i18n/api-text'
import { isPackCalledUnit } from '@/lib/catalog/selling-unit'
import { captureAfter, countChanged, restoreRow, type Db, type Restored, type SnapshotRow } from '@/lib/catalog/controls-log'
import { FORCED_STOCK_SYNC } from '@/lib/catalog/stock-controls'
import { BULK_OPS, OpValueError, applyBulkOp, checkBulkOp } from './bulk-ops'

// The product operations of Controls. The job runner (jobs.ts) works them a slice of products at a time, each slice
// in one transaction with its before-snapshot; a rollback writes the snapshots back.

export type { SnapshotRow }
export type VariantUnitRow = { variant_id: string; product_id: string; before: Record<string, unknown> | null }
export type ImageSlotRow = { product_id: string; rows: Record<string, unknown>[] }
export type OperationSnapshot = {
  products?: SnapshotRow[]
  variants?: SnapshotRow[]
  subs?: SnapshotRow[]
  variantUnits?: VariantUnitRow[]
  productImages?: ImageSlotRow[]
  categories?: SnapshotRow[]
  brands?: SnapshotRow[]
}
export type OpResult = { updated: number; snapshot: OperationSnapshot; logValue: unknown }

const PRICE_OPS = ['inflate_price', 'set_discount', 'set_mrp_ex_gst']
const KIND_TABLES = { products: 'products', variants: 'product_variants', subs: 'product_sub_variants' } as const
const PRICE_FIELDS = ['mrp_ex_gst', 'mrp', 'price_ex_gst', 'base_price', 'discount_pct']
// Variant price rows use `price` instead of `base_price`.
const VARIANT_PRICE_FIELDS = ['mrp_ex_gst', 'mrp', 'price_ex_gst', 'price', 'discount_pct']

const bool = (v: unknown) => v === 'true' || v === true
async function wholeDays(v: unknown, key: 'handlingDaysMin' | 'warrantyMonthsMin'): Promise<number> {
  const n = parseInt(String(v))
  if (!isNaN(n) && n >= 0) return n
  const t = await getTranslations('admin.core')
  throw new OpValueError(key === 'handlingDaysMin' ? t('api.controls.handlingDaysMin') : t('api.controls.warrantyMonthsMin'))
}

// One product column each; the value as stored. set_active also clears the on-sale mark (lib/catalog/on-sale-switch.ts),
// so a category or brand switch never brings back what was chosen here; the mark is in the snapshot for a rollback.
const SIMPLE: Record<string, { columns: string[]; value: (v: any) => unknown }> = {
  set_tax_class: { columns: ['tax_class'], value: v => v },
  set_condition: { columns: ['condition'], value: v => v },
  set_shipping_class: { columns: ['shipping_class'], value: v => v },
  set_handling_days: { columns: ['handling_days'], value: v => wholeDays(v, 'handlingDaysMin') },
  set_warranty_months: { columns: ['warranty_months'], value: v => wholeDays(v, 'warrantyMonthsMin') },
  set_target_gender: { columns: ['target_gender'], value: v => v },
  set_grade: { columns: ['grade'], value: v => v || null },
  set_hsn_code: { columns: ['hsn_code'], value: v => v },
  set_country_of_origin: { columns: ['country_of_origin'], value: v => v },
  set_featured: { columns: ['is_featured'], value: bool },
  set_searchable: { columns: ['is_searchable'], value: bool },
  set_active: { columns: ['is_active', 'off_with'], value: bool },
}

export function isProductOp(operation: string): boolean {
  return PRICE_OPS.includes(operation) || operation in SIMPLE || operation === 'set_selling_unit' || BULK_OPS.has(operation)
}

export function deriveFromMrpEx(mrpEx: number, discPct: number, gstPct: number) {
  const priceEx = round2(mrpEx * (1 - discPct / 100))
  const gstMult = 1 + gstPct / 100
  return { mrp_ex_gst: mrpEx, mrp: round2(mrpEx * gstMult), price_ex_gst: priceEx, base_price: round2(priceEx * gstMult) }
}

async function priceValue(operation: string, value: unknown): Promise<number> {
  const n = parseFloat(String(value))
  const t = await getTranslations('admin.core')
  if (operation === 'inflate_price' && !(n > 0)) throw new OpValueError(t('api.controls.percentagePositive'))
  if (operation === 'set_discount' && (isNaN(n) || n < 0 || n > 100)) throw new OpValueError(t('api.controls.discountRange'))
  if (operation === 'set_mrp_ex_gst' && !(n > 0)) throw new OpValueError(t('api.controls.mrpPositive'))
  return n
}

type UnitValue = { unit: string; factor: number; dimension: string; display_label: string | null; minQ: number; maxQ: number | null; stepQ: number }
async function unitValue(value: any): Promise<UnitValue> {
  const t = await getTranslations('admin.core')
  if (!value || typeof value !== 'object') throw new OpValueError(t('api.controls.unitConfigRequired'))
  const { unit, factor, dimension = 'count', display_label, min_qty, max_qty, qty_step } = value
  if (!unit) throw new OpValueError(t('api.controls.unitNameRequired'))
  const f = parseFloat(factor)
  if (!Number.isFinite(f) || f <= 0) throw new OpValueError(t('api.controls.factorPositive'))
  if (isPackCalledUnit(unit, f)) throw new OpValueError(await adminApi('packCalledUnit'))
  return {
    unit,
    factor: f,
    dimension,
    display_label: display_label ?? null,
    minQ: parseFloat(min_qty) || 1,
    maxQ: max_qty != null && max_qty !== '' ? parseFloat(max_qty) : null,
    stepQ: parseFloat(qty_step) || 1,
  }
}

/** The value checks of an operation, before its job starts: a bad value is refused there, not product by product. */
export async function checkProductOp(db: Db, operation: string, value: any, ids: string[]): Promise<void> {
  if (PRICE_OPS.includes(operation)) await priceValue(operation, value)
  else if (SIMPLE[operation]) await SIMPLE[operation].value(value)
  else if (operation === 'set_selling_unit') await unitValue(value)
  else if (BULK_OPS.has(operation)) await checkBulkOp(db, operation, value, ids)
  else {
    const t = await getTranslations('admin.core')
    throw new OpValueError(t('api.controls.unknownOperation', { operation }))
  }
}

async function snapshotPrices(db: Db, operation: string, ids: string[]): Promise<OperationSnapshot> {
  const snap: OperationSnapshot = { products: [], variants: [], subs: [] }
  const rows = await db.query(`SELECT id, name, ${PRICE_FIELDS.join(', ')} FROM products WHERE id = ANY($1::uuid[])`, [ids])
  snap.products = rows.rows.map(r => ({ id: r.id, name: r.name, before: Object.fromEntries(PRICE_FIELDS.map(f => [f, r[f]])) }))
  // set_mrp_ex_gst is product-only; the other two change variants and sub-variants too.
  if (operation === 'set_mrp_ex_gst') return snap
  const cols = (a: string) => VARIANT_PRICE_FIELDS.map(f => `${a}.${f}`).join(', ')
  const v = await db.query(
    `SELECT pv.id, ${cols('pv')} FROM product_variants pv WHERE pv.product_id = ANY($1::uuid[]) AND pv.is_active = true`,
    [ids]
  )
  const s = await db.query(
    `SELECT psv.id, ${cols('psv')} FROM product_sub_variants psv JOIN product_variants pv ON pv.id = psv.variant_id
      WHERE pv.product_id = ANY($1::uuid[]) AND pv.is_active = true AND psv.is_active = true`,
    [ids]
  )
  const before = (r: any) => ({ id: r.id, name: '', before: Object.fromEntries(VARIANT_PRICE_FIELDS.map(f => [f, r[f]])) })
  snap.variants = v.rows.map(before)
  snap.subs = s.rows.map(before)
  return snap
}

async function applyPrices(db: Db, operation: string, n: number, ids: string[]): Promise<number> {
  let updated = 0
  const next = (cur: number, disc: number, gst: number) =>
    operation === 'inflate_price' ? deriveFromMrpEx(round2(cur * (1 + n / 100)), disc, gst) : deriveFromMrpEx(cur, operation === 'set_discount' ? n : disc, gst)
  if (operation === 'set_mrp_ex_gst') {
    const rows = await db.query(`SELECT id, discount_pct, gst_percentage FROM products WHERE id=ANY($1::uuid[])`, [ids])
    for (const p of rows.rows) {
      const d = deriveFromMrpEx(n, parseFloat(p.discount_pct) || 0, parseFloat(p.gst_percentage) || 0)
      await db.query(`UPDATE products SET mrp_ex_gst=$1, mrp=$2, price_ex_gst=$3, base_price=$4, updated_at=NOW() WHERE id=$5`, [
        d.mrp_ex_gst, d.mrp, d.price_ex_gst, d.base_price, p.id,
      ])
      updated++
    }
    return updated
  }
  const discountSet = operation === 'set_discount' ? 'discount_pct=$6, ' : ''
  const extra = operation === 'set_discount' ? [n] : []
  const products = await db.query(`SELECT id, mrp_ex_gst, discount_pct, gst_percentage FROM products WHERE id = ANY($1::uuid[])`, [ids])
  for (const p of products.rows) {
    const cur = parseFloat(p.mrp_ex_gst)
    if (isNaN(cur) || cur <= 0) continue
    const d = next(cur, parseFloat(p.discount_pct) || 0, parseFloat(p.gst_percentage) || 0)
    await db.query(`UPDATE products SET ${discountSet}mrp_ex_gst=$1, mrp=$2, price_ex_gst=$3, base_price=$4, updated_at=NOW() WHERE id=$5`, [
      d.mrp_ex_gst, d.mrp, d.price_ex_gst, d.base_price, p.id, ...extra,
    ])
    updated++
  }
  const children = [
    { table: 'product_variants', sql: `SELECT pv.id, pv.mrp_ex_gst, p.discount_pct, p.gst_percentage FROM product_variants pv JOIN products p ON p.id=pv.product_id WHERE pv.product_id=ANY($1::uuid[]) AND pv.is_active=true` },
    {
      table: 'product_sub_variants',
      sql: `SELECT psv.id, psv.mrp_ex_gst, p.discount_pct, p.gst_percentage FROM product_sub_variants psv
              JOIN product_variants pv ON pv.id=psv.variant_id JOIN products p ON p.id=pv.product_id
             WHERE pv.product_id=ANY($1::uuid[]) AND pv.is_active=true AND psv.is_active=true`,
    },
  ]
  // Sub-variants carry their own price: left out, a product's cheapest one would keep its old price.
  for (const c of children) {
    for (const r of (await db.query(c.sql, [ids])).rows) {
      const cur = parseFloat(r.mrp_ex_gst)
      if (isNaN(cur) || cur <= 0) continue
      const d = next(cur, parseFloat(r.discount_pct) || 0, parseFloat(r.gst_percentage) || 0)
      await db.query(`UPDATE ${c.table} SET ${discountSet}mrp_ex_gst=$1, mrp=$2, price_ex_gst=$3, price=$4, updated_at=NOW() WHERE id=$5`, [
        d.mrp_ex_gst, d.mrp, d.price_ex_gst, d.base_price, r.id, ...extra,
      ])
    }
  }
  return updated
}

const UNIT_COLS = ['unit', 'factor', 'dimension', 'display_label', 'min_qty', 'max_qty', 'qty_step']

async function applyUnit(db: Db, value: any, ids: string[], inherit: boolean): Promise<OpResult> {
  const u = await unitValue(value)
  const snapshot: OperationSnapshot = { products: [], variantUnits: [] }
  const rows = await db.query(
    `SELECT p.id, p.name, ${UNIT_COLS.map(c => `pu.${c}`).join(', ')}
       FROM products p
       LEFT JOIN product_units pu ON pu.product_id = p.id AND pu.is_base = true AND pu.variant_id IS NULL AND pu.sub_variant_id IS NULL
      WHERE p.id = ANY($1::uuid[])`,
    [ids]
  )
  snapshot.products = rows.rows.map(r => ({ id: r.id, name: r.name, before: Object.fromEntries(UNIT_COLS.map(c => [c, r[c]])) }))
  if (inherit) {
    // Each variant's base unit row and product_variants.unit change too.
    const v = await db.query(
      `SELECT pv.id AS variant_id, pv.product_id, pv.unit AS variant_unit, ${UNIT_COLS.map(c => `pu.${c}`).join(', ')}
         FROM product_variants pv
         LEFT JOIN product_units pu ON pu.variant_id = pv.id AND pu.sub_variant_id IS NULL AND pu.is_base = true
        WHERE pv.product_id = ANY($1::uuid[]) AND pv.is_active = true`,
      [ids]
    )
    snapshot.variantUnits = v.rows.map(r => ({
      variant_id: r.variant_id,
      product_id: r.product_id,
      before: r.unit == null ? { variant_unit: r.variant_unit } : { ...Object.fromEntries(UNIT_COLS.map(c => [c, r[c]])), variant_unit: r.variant_unit },
    }))
  }
  // The one-base partial index is the target, so renaming the unit doesn't create a duplicate.
  for (const id of ids) {
    await db.query(
      `INSERT INTO product_units (product_id, unit, factor, dimension, display_label, min_qty, max_qty, qty_step, is_base, is_purchase_default)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, false)
       ON CONFLICT (product_id) WHERE is_base = true AND variant_id IS NULL AND sub_variant_id IS NULL
       DO UPDATE SET unit=$2, factor=$3, dimension=$4, display_label=$5, min_qty=$6, max_qty=$7, qty_step=$8, updated_at=NOW()`,
      [id, u.unit, u.factor, u.dimension, u.display_label, u.minQ, u.maxQ, u.stepQ]
    )
  }
  if (inherit) {
    // Variants without units of their own already inherit the product's set; only those with their own set
    // (which replaces the product's whole) get the unit as their base.
    const variants = await db.query(
      `SELECT pv.id, pv.product_id FROM product_variants pv
        WHERE pv.product_id=ANY($1::uuid[]) AND pv.is_active=true
          AND EXISTS (SELECT 1 FROM product_units pu WHERE pu.variant_id = pv.id AND pu.sub_variant_id IS NULL)`,
      [ids]
    )
    for (const v of variants.rows) {
      await db.query(
        `UPDATE product_units SET is_base = false WHERE variant_id = $1 AND sub_variant_id IS NULL AND is_base = true AND unit != $2`,
        [v.id, u.unit]
      )
      await db.query(
        `INSERT INTO product_units (product_id, variant_id, unit, factor, dimension, display_label, min_qty, max_qty, qty_step, is_base, is_purchase_default)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, false)
         ON CONFLICT (variant_id, unit) WHERE variant_id IS NOT NULL AND sub_variant_id IS NULL
         DO UPDATE SET factor=$4, dimension=$5, display_label=$6, min_qty=$7, max_qty=$8, qty_step=$9, is_base=true, updated_at=NOW()`,
        [v.product_id, v.id, u.unit, u.factor, u.dimension, u.display_label, u.minQ, u.maxQ, u.stepQ]
      )
    }
    await db.query(`UPDATE product_variants SET unit=$1, updated_at=NOW() WHERE product_id=ANY($2::uuid[]) AND is_active=true`, [u.unit, ids])
  }
  return { updated: ids.length, snapshot, logValue: value }
}

// What each row holds once the change is written: a rollback puts back only rows that still hold it.
async function withAfter(db: Db, r: OpResult): Promise<OpResult> {
  for (const [kind, table] of Object.entries(KIND_TABLES)) await captureAfter(db, table, r.snapshot[kind as keyof typeof KIND_TABLES])
  return r
}

/** Applies the operation to these products and returns their before-snapshot. Runs inside the caller's transaction. */
export async function applyProductOp(
  db: Db,
  operation: string,
  value: any,
  ids: string[],
  { inheritToVariants }: { inheritToVariants: boolean }
): Promise<OpResult> {
  if (PRICE_OPS.includes(operation)) {
    const n = await priceValue(operation, value)
    const snapshot = await snapshotPrices(db, operation, ids)
    return withAfter(db, { updated: await applyPrices(db, operation, n, ids), snapshot, logValue: value })
  }
  const simple = SIMPLE[operation]
  if (simple) {
    const v = await simple.value(value)
    const rows = await db.query(`SELECT id, name, ${simple.columns.join(', ')} FROM products WHERE id = ANY($1::uuid[])`, [ids])
    const products = rows.rows.map(r => ({ id: r.id, name: r.name, before: Object.fromEntries(simple.columns.map(c => [c, r[c]])) }))
    const set = simple.columns.length > 1 ? `${simple.columns[0]}=$1, off_with=NULL` : `${simple.columns[0]}=$1`
    await db.query(`UPDATE products SET ${set}, updated_at=NOW() WHERE id=ANY($2::uuid[])`, [v, ids])
    return withAfter(db, { updated: ids.length, snapshot: { products }, logValue: value })
  }
  if (operation === 'set_selling_unit') return applyUnit(db, value, ids, inheritToVariants)
  if (BULK_OPS.has(operation)) return withAfter(db, await applyBulkOp(db, operation, value, ids, { inheritToVariants }))
  const t = await getTranslations('admin.core')
  throw new OpValueError(t('api.controls.unknownOperation', { operation }))
}

// A pack from before may have been called "unit", which is a single piece.
const unitName = (b: any) => (isPackCalledUnit(b.unit, b.factor) ? 'pack' : b.unit)

async function restoreUnit(db: Db, kind: 'products' | 'variantUnits', row: any): Promise<void> {
  const b = row.before ?? {}
  if (kind === 'products') {
    if (b.unit == null) {
      await db.query(`DELETE FROM product_units WHERE product_id = $1 AND is_base = true AND variant_id IS NULL`, [row.id])
      return
    }
    await db.query(
      `INSERT INTO product_units (product_id, unit, factor, dimension, display_label, min_qty, max_qty, qty_step, is_base, is_purchase_default)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, false)
       ON CONFLICT (product_id) WHERE is_base = true AND variant_id IS NULL AND sub_variant_id IS NULL
       DO UPDATE SET unit=$2, factor=$3, dimension=$4, display_label=$5, min_qty=$6, max_qty=$7, qty_step=$8, updated_at=NOW()`,
      [row.id, unitName(b), b.factor, b.dimension, b.display_label, b.min_qty, b.max_qty, b.qty_step]
    )
    return
  }
  await db.query(`UPDATE product_variants SET unit = $1, updated_at = NOW() WHERE id = $2`, [b.variant_unit ?? null, row.variant_id])
  if (b.unit == null) {
    // No base unit row before: remove the one the operation made (sub-variant rows carry their variant_id; they stay).
    await db.query(`DELETE FROM product_units WHERE variant_id = $1 AND sub_variant_id IS NULL AND is_base = true`, [row.variant_id])
    return
  }
  await db.query(
    `INSERT INTO product_units (product_id, variant_id, unit, factor, dimension, display_label, min_qty, max_qty, qty_step, is_base, is_purchase_default)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, false)
     ON CONFLICT (variant_id, unit) WHERE variant_id IS NOT NULL AND sub_variant_id IS NULL
     DO UPDATE SET factor=$4, dimension=$5, display_label=$6, min_qty=$7, max_qty=$8, qty_step=$9, is_base=true, updated_at=NOW()`,
    [row.product_id, row.variant_id, unitName(b), b.factor, b.dimension, b.display_label, b.min_qty, b.max_qty, b.qty_step]
  )
}

const IMAGE_COLS = [
  'id', 'product_id', 'image_url', 'thumbnail_url', 's3_bucket', 's3_key', 's3_thumbnail_key',
  'file_name', 'file_size', 'mime_type', 'width', 'height', 'alt_text', 'display_order', 'is_primary',
]

// The slot's old row goes back verbatim: its S3 objects were never deleted.
async function restoreImage(db: Db, snap: ImageSlotRow): Promise<void> {
  for (const r of snap.rows) {
    await db.query(`DELETE FROM product_images WHERE product_id = $1 AND display_order = $2`, [snap.product_id, r.display_order])
    await db.query(
      `INSERT INTO product_images (${IMAGE_COLS.join(', ')}) VALUES (${IMAGE_COLS.map((_, i) => `$${i + 1}`).join(',')})`,
      IMAGE_COLS.map(c => r[c])
    )
  }
  await (await import('@/lib/catalog/product-media')).syncLegacyImagesToMedia(snap.product_id, db as any)
}

export type ProductUnit = { kind: keyof OperationSnapshot; row: any }
const TABLES: Partial<Record<keyof OperationSnapshot, string>> = KIND_TABLES

/** Writes one snapshot unit back unless it was changed since. Returns false for an operation this can't roll back. */
export async function restoreProductUnit(db: Db, operation: string, unit: ProductUnit): Promise<Restored | false> {
  if (operation === 'set_images') {
    if (unit.kind !== 'productImages') return false
    await restoreImage(db, unit.row)
    return 'restored'
  }
  if (operation === 'set_selling_unit') {
    if (unit.kind !== 'products' && unit.kind !== 'variantUnits') return false
    await restoreUnit(db, unit.kind, unit.row)
    return 'restored'
  }
  const table = TABLES[unit.kind]
  if (!table || !(isProductOp(operation) || operation === FORCED_STOCK_SYNC)) return false
  return restoreRow(db, table, unit.row)
}

/** The rows a rollback of the entry would leave as they are. */
export async function productChangedCount(db: Db, logId: string, _operation: string): Promise<number> {
  let n = 0
  for (const [kind, table] of Object.entries(KIND_TABLES)) n += await countChanged(db, logId, kind, table)
  return n
}

const LABELS: Record<string, string> = {
  products: `SELECT name FROM products WHERE id = $1`,
  productImages: `SELECT name FROM products WHERE id = $1`,
  variants: `SELECT concat_ws(' · ', p.name, pv.variant_name) AS name FROM product_variants pv JOIN products p ON p.id = pv.product_id WHERE pv.id = $1`,
  variantUnits: `SELECT concat_ws(' · ', p.name, pv.variant_name) AS name FROM product_variants pv JOIN products p ON p.id = pv.product_id WHERE pv.id = $1`,
  subs: `SELECT concat_ws(' · ', p.name, pv.variant_name, psv.sub_variant_name) AS name FROM product_sub_variants psv
           JOIN product_variants pv ON pv.id = psv.variant_id JOIN products p ON p.id = pv.product_id WHERE psv.id = $1`,
}

/** The name History lists a unit by: the product, and its option and sub-option. */
export async function unitLabel(db: Db, unit: ProductUnit): Promise<{ id: string | null; name: string | null }> {
  const id = unit.row?.id ?? unit.row?.variant_id ?? unit.row?.product_id ?? null
  if (unit.row?.name) return { id, name: unit.row.name }
  const key = unit.kind === 'variantUnits' ? unit.row?.variant_id : unit.kind === 'productImages' ? unit.row?.product_id : id
  const sql = LABELS[unit.kind]
  const name = sql && key ? ((await db.query(sql, [key])).rows[0]?.name ?? null) : null
  return { id, name }
}
