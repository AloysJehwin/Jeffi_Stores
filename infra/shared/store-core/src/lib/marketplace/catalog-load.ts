import { channelStockMode, ownNumbers, unitOf } from '@/lib/channels/channel-stock'
import { inferAxisKind } from '@/lib/channel-standard/axes'
import { loadChannelContext, prepareProducts } from '@/lib/channel-standard/load'
import { SIZE_LIKE } from '@/lib/channel-standard/profiles'
import { familyToRows } from '@/lib/channel-standard/sheets'
import { isStandardChannel } from '@/lib/channel-standard/types'
import { unitValues } from '@/lib/channel-standard/field-maps/fields'
import { getBusinessValues } from '@/lib/catalog/site-controls'
import { loadBrandGate } from '@/lib/channels/brand-approvals'
import { unitListedSql } from '@/lib/channels/product-choice'
import { queryMany } from '@/lib/shared/db'
import type { MarketplaceChannel } from './types'

// Every sellable unit (a product with no active variants, a variant with no active sub-variants, or
// a sub-variant) with its catalogue data, images (variant images first) and the channel's listing.

export type UnitLevel = 'product' | 'variant' | 'sub_variant'
export type ListingStatus = 'unmapped' | 'mapped' | 'submitted' | 'live' | 'rejected' | 'inactive'

export interface UnitListing {
  id: string
  marketplaceSku: string | null
  styleId: string | null
  status: ListingStatus
  issues: string[]
  category: string | null
  listingRef: string | null
  listedPrice: number | null
  listedMrp: number | null
  lastTaskId: string | null
  syncedAt: string | null
}

export interface SellableUnit {
  key: string
  level: UnitLevel
  productId: string
  variantId: string | null
  subVariantId: string | null
  name: string
  variantName: string | null
  subVariantName: string | null
  ourSku: string | null
  size: string | null
  colour: string | null
  brand: string | null
  brandId: string | null
  /** The brand isn't approved for this marketplace (Brand approvals): never exported or submitted. */
  brandBlocked: boolean
  /** The store lists it on this marketplace (channels/product-choice.ts); if not, it is never exported or submitted. */
  listed: boolean
  category: string | null
  description: string | null
  shortDescription: string | null
  material: string | null
  hsn: string | null
  gstRate: number | null
  gtin: string | null
  price: number | null
  mrp: number | null
  quantity: number | null
  stockStatus: string | null
  weightGrams: number | null
  lengthCm: number | null
  breadthCm: number | null
  heightCm: number | null
  attributes: Record<string, string>
  /** Product-level catalogue fields (Legal Metrology, warranty, usage…) keyed by DETAIL_FIELDS. */
  details?: Record<string, string | null>
  images: string[]
  listing: UnitListing | null
  /** How the channel product standard converts this unit (loaded with `standard: true`). */
  standard?: UnitStandard | null
}

export interface UnitStandard {
  /** Flipkart Style Code, Myntra style group, AJIO style code. */
  styleCode: string
  /** Joins the styles one product became (Flipkart Group ID, Myntra colour group). */
  groupId: string | null
  title: string
  taxCode: string | null
  /** What blocks this unit on the channel (its own and its product's). */
  errors: string[]
  warnings: string[]
  /** Our field values for the unit, by field-map key. */
  values: Record<string, string>
  /** The product's category and its parents, nearest first (field maps per category). */
  categoryIds: string[]
}

/** Product columns a marketplace template can take as-is. */
export const DETAIL_FIELDS = [
  'country_of_origin', 'manufacturer_name', 'manufacturer_address', 'packer_name', 'packer_address',
  'importer_name', 'importer_address', 'consumer_care', 'model_number', 'pack_size', 'in_the_box',
  'care_instructions', 'safety_warnings', 'target_gender', 'mpn', 'warranty_type', 'warranty_months',
  'return_window_days', 'net_quantity', 'net_quantity_unit',
] as const

export const unitKey = (productId: string, variantId?: string | null, subVariantId?: string | null) => `${productId}:${variantId ?? ''}:${subVariantId ?? ''}`

export function parseUnitKey(key: string): { productId: string; variantId: string | null; subVariantId: string | null } | null {
  const [p, v, s, extra] = String(key).split(':')
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (extra !== undefined || !uuid.test(p ?? '') || (v && !uuid.test(v)) || (s && !uuid.test(s)) || (s && !v)) return null
  return { productId: p, variantId: v || null, subVariantId: s || null }
}

const num = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

function flatAttrs(...sources: unknown[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const src of sources) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) continue
    for (const [k, v] of Object.entries(src as Record<string, unknown>)) {
      if (v == null || typeof v === 'object') continue
      const s = String(v).trim()
      if (s) out[k] = s
    }
  }
  return out
}

const attrOfKind = (attrs: Record<string, string>, ok: (k: ReturnType<typeof inferAxisKind>) => boolean) =>
  Object.entries(attrs).find(([k]) => ok(inferAxisKind(k)))?.[1] ?? null

/** Size and colour from the level labels by their axis kind (lib/channel-standard/axes.ts), then attributes. */
export function sizeAndColour(r: {
  variant_type?: string | null
  sub_variant_type?: string | null
  variant_name?: string | null
  sub_variant_name?: string | null
  product_size?: string | null
  attributes: Record<string, string>
}): { size: string | null; colour: string | null } {
  let size: string | null = null
  let colour: string | null = null
  const levels: [string | null | undefined, string | null | undefined][] = [
    [r.sub_variant_type, r.sub_variant_name],
    [r.variant_type, r.variant_name],
  ]
  for (const [type, name] of levels) {
    if (!type || !name) continue
    const kind = inferAxisKind(type)
    if (!size && SIZE_LIKE.includes(kind)) size = name
    else if (!colour && kind === 'colour') colour = name
  }
  size ??= attrOfKind(r.attributes, k => k === 'size') ?? r.product_size ?? null
  colour ??= attrOfKind(r.attributes, k => k === 'colour')
  return { size, colour }
}

const DETAIL_COLS = DETAIL_FIELDS.map(f => `p.${f}`).join(', ')
const LISTED = (channel: MarketplaceChannel) => unitListedSql(channel, 'u.product_id', 'u.variant_id', 'u.sub_variant_id')

const unitsSql = (channel: MarketplaceChannel) => `
  WITH u AS (
    SELECT 'sub_variant' AS level, p.id AS product_id, v.id AS variant_id, sv.id AS sub_variant_id, sv.sku AS our_sku,
           v.variant_name, sv.sub_variant_name, COALESCE(sv.price, v.price, p.base_price) AS price, COALESCE(sv.mrp, v.mrp, p.mrp) AS mrp,
           sv.inventory_quantity AS qty, sv.stock_status, COALESCE(v.gtin, p.gtin) AS gtin,
           COALESCE(sv.weight_grams, v.weight_grams, p.weight_grams) AS weight_grams, COALESCE(sv.length_cm, v.length_cm, p.length_cm) AS length_cm,
           COALESCE(sv.breadth_cm, v.breadth_cm, p.breadth_cm) AS breadth_cm, COALESCE(sv.height_cm, v.height_cm, p.height_cm) AS height_cm,
           v.attributes AS v_attrs, sv.attributes AS sv_attrs, COALESCE(v.variant_type, p.variant_type) AS variant_type,
           COALESCE(v.sub_variant_type, p.sub_variant_type) AS sub_variant_type
      FROM product_sub_variants sv JOIN product_variants v ON v.id = sv.variant_id JOIN products p ON p.id = sv.product_id
     WHERE sv.is_active AND COALESCE(v.is_active, true) AND COALESCE(p.is_active, true) AND NOT COALESCE(p.is_digital, false)
    UNION ALL
    SELECT 'variant', p.id, v.id, NULL, v.sku, v.variant_name, NULL, COALESCE(v.price, p.base_price), COALESCE(v.mrp, p.mrp),
           v.inventory_quantity, v.stock_status, COALESCE(v.gtin, p.gtin), COALESCE(v.weight_grams, p.weight_grams),
           COALESCE(v.length_cm, p.length_cm), COALESCE(v.breadth_cm, p.breadth_cm), COALESCE(v.height_cm, p.height_cm),
           v.attributes, NULL, COALESCE(v.variant_type, p.variant_type), NULL
      FROM product_variants v JOIN products p ON p.id = v.product_id
     WHERE COALESCE(v.is_active, true) AND COALESCE(p.is_active, true) AND NOT COALESCE(p.is_digital, false)
       AND NOT EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = v.id AND sv.is_active)
    UNION ALL
    SELECT 'product', p.id, NULL, NULL, p.sku, NULL, NULL, p.base_price, p.mrp, p.inventory_quantity, p.stock_status, p.gtin,
           p.weight_grams, p.length_cm, p.breadth_cm, p.height_cm, NULL, NULL, NULL, NULL
      FROM products p
     WHERE COALESCE(p.is_active, true) AND NOT COALESCE(p.is_digital, false)
       AND NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND COALESCE(v.is_active, true))
  )
  SELECT u.*, p.name, p.description, p.short_description, p.material, p.hsn_code, p.gst_percentage, p.size AS product_size,
         p.color AS product_color, p.specifications AS p_specs, ${DETAIL_COLS},
         b.name AS brand, p.brand_id::text AS brand_id, c.name AS category,
         l.id AS listing_id, l.marketplace_sku, l.style_id, l.status AS listing_status, l.issues, l.category AS listing_category,
         l.listing_ref, l.listed_price, l.listed_mrp, l.last_task_id, l.synced_at,
         ${LISTED(channel)} AS listed
    FROM u JOIN products p ON p.id = u.product_id
    LEFT JOIN brands b ON b.id = p.brand_id
    LEFT JOIN categories c ON c.id = p.category_id
    LEFT JOIN marketplace_listings l ON l.channel = $1 AND l.product_id = u.product_id
         AND l.variant_id IS NOT DISTINCT FROM u.variant_id AND l.sub_variant_id IS NOT DISTINCT FROM u.sub_variant_id
   WHERE ($2::uuid[] IS NULL OR u.product_id = ANY($2::uuid[])) AND ($4::boolean IS NOT TRUE OR ${LISTED(channel)})
   ORDER BY p.name, u.variant_name NULLS FIRST, u.sub_variant_name NULLS FIRST
   LIMIT $3`

export const MAX_UNITS = 5000

/** Units for a channel, optionally only some products, or only those the store lists there (`listed`). Images are attached
 * when `images` is set; with `standard`, each unit also carries how the channel product standard converts it and what blocks it. */
export async function loadSellableUnits(
  channel: MarketplaceChannel,
  opts: { productIds?: string[]; listed?: boolean; images?: boolean; limit?: number; standard?: boolean } = {}
): Promise<SellableUnit[]> {
  const rows = await queryMany<any>(unitsSql(channel), [channel, opts.productIds?.length ? opts.productIds : null, Math.min(opts.limit ?? MAX_UNITS, MAX_UNITS), opts.listed ?? false])
  // With stock validation off a listing starts with the channel's own number, where it has one.
  const own = (await channelStockMode()) === 'own' ? await ownNumbers(channel, [...new Set(rows.map(r => String(r.product_id)))]) : null
  const images = opts.images === false ? null : await loadImages(rows)
  const gate = await loadBrandGate(channel)
  const units: SellableUnit[] = rows.map(r => {
    const unitAttrs = flatAttrs(r.v_attrs, r.sv_attrs)
    const sc = sizeAndColour({ ...r, attributes: unitAttrs })
    const size = sc.size
    const colour = sc.colour ?? r.product_color ?? null
    // Product specifications are selectable as attr:<key> too; the unit's own attributes win.
    const attributes = { ...flatAttrs(r.p_specs), ...unitAttrs }
    const details = Object.fromEntries(DETAIL_FIELDS.map(f => [f, r[f] == null || r[f] === '' ? null : String(r[f])]))
    const variantImgs = r.variant_id ? images?.variant.get(r.variant_id) ?? [] : []
    const productImgs = images?.product.get(r.product_id) ?? []
    return {
      key: unitKey(r.product_id, r.variant_id, r.sub_variant_id),
      level: r.level,
      productId: r.product_id,
      variantId: r.variant_id ?? null,
      subVariantId: r.sub_variant_id ?? null,
      name: r.name,
      variantName: r.variant_name ?? null,
      subVariantName: r.sub_variant_name ?? null,
      ourSku: r.our_sku || null,
      size,
      colour,
      brand: r.brand ?? null,
      brandId: r.brand_id ?? null,
      brandBlocked: !gate.allows(r.brand_id),
      listed: r.listed !== false,
      category: r.category ?? null,
      description: r.description ?? null,
      shortDescription: r.short_description ?? null,
      material: r.material ?? null,
      hsn: r.hsn_code ?? null,
      gstRate: num(r.gst_percentage),
      gtin: r.gtin ?? null,
      price: num(r.price),
      mrp: num(r.mrp),
      quantity: own?.get(unitOf(r)) ?? num(r.qty),
      stockStatus: r.stock_status ?? null,
      weightGrams: num(r.weight_grams),
      lengthCm: num(r.length_cm),
      breadthCm: num(r.breadth_cm),
      heightCm: num(r.height_cm),
      attributes,
      details,
      images: [...new Set([...variantImgs, ...productImgs])].slice(0, 20),
      listing: r.listing_id
        ? {
            id: r.listing_id,
            marketplaceSku: r.marketplace_sku ?? null,
            styleId: r.style_id ?? null,
            status: r.listing_status,
            issues: Array.isArray(r.issues) ? r.issues.map(String) : [],
            category: r.listing_category ?? null,
            listingRef: r.listing_ref ?? null,
            listedPrice: num(r.listed_price),
            listedMrp: num(r.listed_mrp),
            lastTaskId: r.last_task_id ?? null,
            syncedAt: r.synced_at ? new Date(r.synced_at).toISOString() : null,
          }
        : null,
    }
  })
  return opts.standard ? withStandard(channel, units) : units
}

/** Size, colour, style and attributes from the channel standard; the unit keeps its own values where it has none. */
async function withStandard(channel: MarketplaceChannel, units: SellableUnit[]): Promise<SellableUnit[]> {
  const ids = [...new Set(units.map(u => u.productId))]
  // A channel without a standard profile lists the store's own values.
  if (!ids.length || !isStandardChannel(channel)) return units
  const [prepared, b] = await Promise.all([prepareProducts(channel, ids, await loadChannelContext(channel)), getBusinessValues().catch(() => null)])
  const business = b && (b.sellerName || b.sellerAddress) ? { name: b.sellerName || null, address: b.sellerAddress || null } : null
  const rows = new Map<string, { row: ReturnType<typeof familyToRows>[number]; errors: string[]; warnings: string[]; values: Record<string, string>; categoryIds: string[] }>()
  for (const p of prepared.values()) {
    const msgs = (key: string, sev: 'error' | 'warning') => [...new Set(p.issues.filter(i => i.severity === sev && (!i.unitKey || i.unitKey === key)).map(i => i.message))]
    const byKey = new Map(p.family.units.map(u => [u.key, u]))
    for (const row of familyToRows(p.family, channel, p.plan, p.rule))
      rows.set(row.unitKey, {
        row,
        errors: msgs(row.unitKey, 'error'),
        warnings: msgs(row.unitKey, 'warning'),
        values: unitValues(p.family, byKey.get(row.unitKey) ?? null, { business, title: row.title }),
        categoryIds: p.family.categoryIds,
      })
  }
  return units.map(u => {
    const hit = rows.get(u.key)
    if (!hit) return { ...u, standard: null }
    const { row } = hit
    return {
      ...u,
      size: row.size ?? u.size,
      colour: row.colour ?? u.colour,
      price: row.price ?? u.price,
      mrp: row.mrp ?? u.mrp,
      attributes: { ...u.attributes, ...row.fields },
      images: row.images.length ? row.images : u.images,
      standard: { styleCode: row.styleCode, groupId: row.groupId, title: row.title, taxCode: row.taxCode, errors: hit.errors, warnings: hit.warnings, values: hit.values, categoryIds: hit.categoryIds },
    }
  })
}

async function loadImages(rows: { product_id: string; variant_id: string | null }[]) {
  const productIds = [...new Set(rows.map(r => r.product_id))]
  const variantIds = [...new Set(rows.map(r => r.variant_id).filter((v): v is string => !!v))]
  const [pi, vi] = await Promise.all([
    productIds.length
      ? queryMany<{ owner: string; image_url: string }>(
          `SELECT product_id AS owner, image_url FROM product_images WHERE product_id = ANY($1::uuid[]) AND image_url IS NOT NULL
            ORDER BY product_id, is_primary DESC NULLS LAST, display_order NULLS LAST, created_at`,
          [productIds]
        )
      : [],
    variantIds.length
      ? queryMany<{ owner: string; image_url: string }>(
          `SELECT variant_id AS owner, image_url FROM variant_images WHERE variant_id = ANY($1::uuid[]) AND image_url IS NOT NULL
            ORDER BY variant_id, is_primary DESC NULLS LAST, display_order NULLS LAST, created_at`,
          [variantIds]
        )
      : [],
  ])
  const group = (list: { owner: string; image_url: string }[]) => {
    const m = new Map<string, string[]>()
    for (const r of list) m.set(r.owner, [...(m.get(r.owner) ?? []), r.image_url])
    return m
  }
  return { product: group(pi), variant: group(vi) }
}

/** One line per unit for display: "Tee · Red · M". */
export const unitLabel = (u: Pick<SellableUnit, 'name' | 'variantName' | 'subVariantName'>) => [u.name, u.variantName, u.subVariantName].filter(Boolean).join(' · ')
