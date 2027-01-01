// The product form's detail fields (codes, physical, compliance, delivery, digital, subscription, search, tax,
// audience): read once, written to their columns the same way by the edit page's direct save and by createProduct.
import { toAmount } from '@/lib/catalog/product-validation'
import { normalizeSubscriptionPrice, normalizeSubscriptionPrices } from '@/lib/subscriptions/sellable'
import { normalizeCycleCount } from '@/lib/subscriptions/intervals'
import { cleanStandardAttributes } from '@/lib/channel-standard/attributes'
import { supplierPrice } from '@jeffi/api-contracts/src/list-price'
import { costFollowsSupplier } from '@/lib/purchasing/supplier-cost'
import { isAxisKind } from '@/lib/channel-standard/axes'

type Exec = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const floatOrNull = (v: unknown): number | null => {
  const n = toAmount(v as string)
  return n == null || Number.isNaN(n) ? null : n
}
const intOrNull = (v: unknown): number | null => {
  const n = floatOrNull(v)
  return n == null ? null : Math.round(n)
}
const text = (v: unknown): string | null => (v as string) || null
/** An option's name as supplier rows of a new product refer to it. */
export const optionNameKey = (name: unknown) => String(name ?? '').trim().toUpperCase()
const list = (v: unknown): string[] | null =>
  (v as string)
    ? (v as string)
        .split(',')
        .map(s => s.trim())
        .filter(Boolean)
    : null

/** What was typed under Channels: only the posted fields, so a save without them leaves the stored ones alone. */
function channelColumns(get: (key: string) => unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  try {
    const attributes = JSON.parse(String(get('standard_attributes') ?? 'null'))
    if (attributes) out.standard_attributes = cleanStandardAttributes(attributes)
  } catch {
    // Not the form's own: nothing to save.
  }
  for (const axis of ['variant_axis', 'sub_variant_axis']) {
    const kind = get(axis)
    if (kind != null) out[axis] = isAxisKind(kind) ? kind : null
  }
  return out
}

/**
 * The detail columns as the form posts them, in the order the edit page writes them. `specifications` comes parsed:
 * a malformed one is the caller's error to report.
 */
export function readProductDetails(
  get: (key: string) => unknown,
  ctx: { isDigital: boolean; hasVariants: boolean; specifications: unknown }
) {
  const intervals = list(get('subscription_intervals')) ?? []
  const columns = {
    made_by_us: get('made_by_us') === 'true',
    extra_delivery_days: intOrNull(get('extra_delivery_days')) ?? 0,
    barcode: text(get('barcode')),
    isbn: text(get('isbn')),
    asin: text(get('asin')),
    brand_part_number: text(get('brand_part_number')),
    country_of_origin: ((get('country_of_origin') as string) || '').slice(0, 2).toUpperCase() || null,
    shelf_life_days: intOrNull(get('shelf_life_days')),
    grade: text(get('grade')),
    specifications: ctx.specifications,
    color: text(get('color')),
    color_hex: text(get('color_hex')),
    volume_ml: floatOrNull(get('volume_ml')),
    net_weight_grams: intOrNull(get('net_weight_grams')),
    fragile: get('fragile') === 'true',
    hazardous: get('hazardous') === 'true',
    flammable: get('flammable') === 'true',
    perishable: !ctx.isDigital && get('perishable') === 'true',
    serialized: !ctx.isDigital && get('serialized') === 'true',
    certifications: list(get('certifications')),
    compliance_standard: text(get('compliance_standard')),
    safety_rating: text(get('safety_rating')),
    warranty_months: intOrNull(get('warranty_months')),
    warranty_type: text(get('warranty_type')),
    condition: (get('condition') as string) || 'new',
    is_cod_allowed: get('is_cod_allowed') !== 'false',
    launch_date: text(get('launch_date')),
    discontinue_date: text(get('discontinue_date')),
    sort_order: intOrNull(get('sort_order')) ?? 0,
    handling_days: intOrNull(get('handling_days')) ?? 1,
    shipping_class: (get('shipping_class') as string) || 'standard',
    is_oversized: get('is_oversized') === 'true',
    is_digital: ctx.isDigital,
    license_type: text(get('license_type')),
    file_format: text(get('file_format')),
    platform_compatibility: list(get('platform_compatibility')),
    is_subscription: get('is_subscription') === 'true',
    subscription_intervals: intervals,
    subscription_interval: intervals[0] ?? null,
    subscription_price: ctx.hasVariants ? null : normalizeSubscriptionPrice(get('subscription_price')),
    subscription_total_cycles: normalizeCycleCount(get('subscription_total_cycles')),
    subscription_min_cycles: normalizeCycleCount(get('subscription_min_cycles')),
    subscription_prices: ctx.hasVariants ? {} : normalizeSubscriptionPrices(get('subscription_prices')),
    is_bundle: get('is_bundle') === 'true',
    meta_title: text(get('meta_title')),
    meta_description: text(get('meta_description')),
    is_searchable: get('is_searchable') !== 'false',
    tax_class: (get('tax_class') as string) || 'standard',
    inclusive_tax: get('inclusive_tax') === 'true',
    age_min: intOrNull(get('age_min')),
    age_max: intOrNull(get('age_max')),
    target_gender: text(get('target_gender')),
    target_audience: list(get('target_audience')),
  }
  // Written by publish and createProduct; the edit page's direct save leaves them as they are.
  const stock = {
    inventory_sync: !ctx.isDigital && get('inventory_sync') === 'true',
    low_stock_threshold: floatOrNull(get('low_stock_threshold')),
  }
  return { columns, stock, channel: channelColumns(get) }
}

/** The form field a detail column is read from. */
export const detailField = (column: string): string =>
  column === 'subscription_interval' ? 'subscription_intervals' : column

/** Appends `column = $n` to `sets` for each column `keep` lets through (all by default), and its value to `params`. */
export function pushColumnSets(
  sets: string[],
  params: unknown[],
  columns: Record<string, unknown>,
  keep: (column: string) => boolean = () => true
): void {
  for (const [column, value] of Object.entries(columns)) {
    if (!keep(column)) continue
    const json = column === 'subscription_prices' || column === 'standard_attributes'
    params.push(json ? JSON.stringify(value) : value)
    sets.push(`${column} = $${params.length}${json ? '::jsonb' : ''}`)
  }
}

/**
 * A new product's supplier price list, as publish applies it to a product that has none yet: per leaf one active row
 * per supplier, the leaf's preferred one flagged and cached on its option. A row tagged with an option's SKU or name counts only
 * for a product with options, an untagged one only for a product without. A new product has no sub-variants, so their
 * rows are left out, and so are suppliers that no longer exist.
 */
export async function insertNewProductSuppliers(
  db: Exec,
  productId: string,
  rows: unknown,
  opts: { hasVariants: boolean; variantIdBySku: Map<string, string>; variantIdByName: Map<string, string>; currency: string }
): Promise<void> {
  const leaves = new Map<string | null, any[]>()
  for (const s of Array.isArray(rows) ? rows : []) {
    if (!s || !UUID_RE.test(String(s.supplier_id ?? '').trim()) || s.sub_variant_name) continue
    const sku = s.variant_sku ? String(s.variant_sku).trim().toUpperCase() : ''
    const name = optionNameKey(s.variant_name)
    if (sku || name ? !opts.hasVariants : opts.hasVariants) continue
    const variantId = sku ? opts.variantIdBySku.get(sku) : name ? opts.variantIdByName.get(name) : null
    if (variantId === undefined) continue
    leaves.set(variantId, [...(leaves.get(variantId) ?? []), s])
  }
  if (leaves.size === 0) return
  const supplierOf = (s: any) => String(s.supplier_id).trim().toLowerCase()
  const ids = [...new Set([...leaves.values()].flat().map(supplierOf))]
  const known = new Set(
    (await db.query('SELECT id FROM suppliers WHERE id = ANY($1::uuid[])', [ids])).rows.map(r => String(r.id))
  )
  for (const [variantId, leafRows] of leaves) {
    // A supplier listed twice keeps its last row, as publishing both would.
    const bySupplier = new Map(leafRows.map(s => [supplierOf(s), s]))
    const preferred = leafRows.find(s => s.is_preferred)
    let cached: string | null = null
    for (const [supplierId, s] of bySupplier) {
      const price = supplierPrice(s)
      if (!known.has(supplierId) || !price) continue
      const isPreferred = !!preferred && supplierOf(preferred) === supplierId
      await db.query(
        `INSERT INTO product_suppliers
           (product_id, variant_id, supplier_id, unit_cost, currency, gst_inclusive, moq, lead_time_days, is_preferred, notes, list_price, discount_pct)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          productId,
          variantId,
          supplierId,
          price.unit_cost,
          s.currency ? String(s.currency).slice(0, 3) : opts.currency,
          price.gst_inclusive,
          s.moq != null && Number.isFinite(Number(s.moq)) ? Number(s.moq) : null,
          s.lead_time_days != null && Number.isInteger(Number(s.lead_time_days)) ? Number(s.lead_time_days) : null,
          isPreferred,
          s.notes ? String(s.notes).slice(0, 500) : null,
          price.list_price,
          price.discount_pct,
        ]
      )
      if (isPreferred) cached = supplierId
    }
    await costFollowsSupplier(db, { product_id: productId, variant_id: variantId, sub_variant_id: null }, null)
    if (variantId && cached)
      await db.query('UPDATE product_variants SET supplier_id = $2::uuid WHERE id = $1', [variantId, cached])
  }
}
