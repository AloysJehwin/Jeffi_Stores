import { buildProductHighlights } from '@/lib/shared/google-merchant-helpers'
import { ATTRIBUTES, ATTRIBUTE_BY_KEY, fromSpecs, normaliseValue } from './attributes'
import { familyAxes } from './axes'
import { cleanGtin } from './gtin'
import type { CanonicalFamily, CanonicalUnit, Party, StandardImage } from './types'

// A product row (lib/merchant/product-fetch.ts) as one canonical family. Pure: nothing is invented.
// Legal Metrology fields fall back to the brand profile only; anything still missing is left null
// for validation to name.

const str = (v: unknown): string | null => {
  if (v == null || typeof v === 'object') return null
  const s = String(v).trim()
  return s || null
}
const num = (v: unknown): number | null => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const list = (v: unknown): any[] => (Array.isArray(v) ? v : [])

function flat(...sources: unknown[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const src of sources) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) continue
    for (const [k, v] of Object.entries(src as Record<string, unknown>)) {
      const s = str(v)
      if (s) out[k] = s
    }
  }
  return out
}

function images(v: unknown): StandardImage[] {
  const seen = new Set<string>()
  const out: StandardImage[] = []
  for (const m of list(v)) {
    const url = str(typeof m === 'string' ? m : m?.url ?? m?.image_url)
    if (!url || seen.has(url)) continue
    seen.add(url)
    out.push({ url, width: num(m?.width), height: num(m?.height) })
  }
  return out
}

/** The 500 g / 10 cm box every new row starts with. */
export const isPlaceholderParcel = (w: number | null, l: number | null, b: number | null, h: number | null) =>
  (w == null || w === 500) && [l, b, h].every(x => x == null || x === 10)

const party = (own: { name: unknown; address: unknown }, brand: { name: unknown; address: unknown }): { party: Party; fromBrand: boolean } => {
  const name = str(own.name)
  const address = str(own.address)
  if (name || address) return { party: { name, address }, fromBrand: false }
  const bn = str(brand.name)
  const ba = str(brand.address)
  return { party: { name: bn, address: ba }, fromBrand: !!(bn || ba) }
}

export function familyFromRow(p: any): CanonicalFamily {
  const brand = p.brands && typeof p.brands === 'object' ? p.brands : {}
  const chain: { id: string; name: string }[] = list(p.categories?.chain).filter(c => c?.id)
  const sources: CanonicalFamily['sources'] = {}

  const maker = party({ name: p.manufacturer_name, address: p.manufacturer_address }, { name: brand.manufacturer_name, address: brand.manufacturer_address })
  const packer = party({ name: p.packer_name, address: p.packer_address }, { name: brand.packer_name, address: brand.packer_address })
  const importer = party({ name: p.importer_name, address: p.importer_address }, { name: brand.importer_name, address: brand.importer_address })
  if (maker.fromBrand) sources.manufacturer = 'brand'
  if (packer.fromBrand) sources.packer = 'brand'
  if (importer.fromBrand) sources.importer = 'brand'
  let coo = str(p.country_of_origin)?.toUpperCase() ?? null
  if (!coo && str(brand.country_of_origin)) {
    coo = str(brand.country_of_origin)!.toUpperCase().slice(0, 2)
    sources.country_of_origin = 'brand'
  }
  let care = str(p.consumer_care)
  if (!care && str(brand.consumer_care)) {
    care = str(brand.consumer_care)
    sources.consumer_care = 'brand'
  }

  // Columns, then what the store set in the registry, then what the specifications say.
  const specs = p.specifications && typeof p.specifications === 'object' ? p.specifications : null
  const stored = p.standard_attributes && typeof p.standard_attributes === 'object' ? p.standard_attributes : {}
  const attributes: Record<string, string> = {}
  for (const def of ATTRIBUTES) {
    const own = def.column ? normaliseValue(def, p[def.column]) : normaliseValue(def, stored[def.key])
    if (own) {
      attributes[def.key] = own
      continue
    }
    const fromSpec = fromSpecs(def, specs)
    if (fromSpec) {
      attributes[def.key] = fromSpec
      sources[def.key] = 'specs'
    }
  }

  const variants = list(p.product_variants).filter(v => v && v.is_active !== false)
  const hasSubs = variants.some(v => list(v.sub_variants).length > 0)
  const firstSubLabel = variants.map(v => str(v.sub_variant_type)).find(Boolean) ?? null
  const axes = familyAxes({
    variantLabel: str(p.variant_type) ?? variants.map(v => str(v.variant_type)).find(Boolean) ?? null,
    subVariantLabel: str(p.sub_variant_type) ?? firstSubLabel,
    variantAxis: p.variant_axis,
    subVariantAxis: p.sub_variant_axis,
    hasVariants: variants.length > 0,
    hasSubVariants: hasSubs,
  })

  const active = p.is_active !== false
  const single = variants.length === 0
  const subsOf = (v: any) => list(v?.sub_variants).filter(sv => sv && sv.is_active !== false)
  const unit = (level: CanonicalUnit['level'], v: any | null, sv: any | null): CanonicalUnit => {
    const own = sv ?? v ?? p
    const w = num(sv?.weight_grams ?? v?.weight_grams ?? p.weight_grams)
    const l = num(sv?.length_cm ?? v?.length_cm ?? p.length_cm)
    const b = num(sv?.breadth_cm ?? v?.breadth_cm ?? p.breadth_cm)
    const h = num(sv?.height_cm ?? v?.height_cm ?? p.height_cm)
    // A barcode names one trade item: a parent's barcode only reaches a unit when it is the parent's only child.
    let gtin = str(sv?.gtin)
    let gtinLevel: CanonicalUnit['gtinLevel'] = gtin ? 'sub_variant' : null
    if (!gtin && v && (!sv || subsOf(v).length === 1)) [gtin, gtinLevel] = [str(v.gtin), str(v.gtin) ? 'variant' : null]
    if (!gtin && (single || (variants.length === 1 && (!sv || subsOf(v).length === 1)))) [gtin, gtinLevel] = [str(p.gtin), str(p.gtin) ? 'product' : null]
    return {
      key: `${p.id}:${v?.id ?? ''}:${sv?.id ?? ''}`,
      level,
      productId: p.id,
      variantId: v?.id ?? null,
      subVariantId: sv?.id ?? null,
      sku: str(own.sku),
      values: [str(v?.variant_name), sv ? str(sv.sub_variant_name) : null].slice(0, axes.length).map(x => x ?? ''),
      price: num(sv?.price) ?? num(v?.price) ?? num(p.base_price),
      mrp: num(sv?.mrp) ?? num(v?.mrp) ?? num(p.mrp),
      gtin: gtin ? cleanGtin(gtin) : null,
      gtinLevel,
      mpn: str(sv?.mpn) ?? str(v?.mpn) ?? (single ? str(p.mpn) : null),
      asin: str(own.asin),
      asinMatch: str(own.asin_match),
      weightGrams: w,
      lengthCm: l,
      breadthCm: b,
      heightCm: h,
      placeholderParcel: isPlaceholderParcel(w, l, b, h),
      quantity: num(own.inventory_quantity),
      stockStatus: str(own.stock_status),
      active: active && own.is_active !== false,
      attributes: flat(v?.attributes, sv?.attributes),
      images: [...images(sv?.media), ...images(v?.media)],
    }
  }
  const units: CanonicalUnit[] = []
  if (single) units.push(unit('product', null, null))
  for (const v of variants) {
    const subs = subsOf(v)
    if (!subs.length) units.push(unit('variant', v, null))
    for (const sv of subs) units.push(unit('sub_variant', v, sv))
  }
  // Barcodes on a parent with several children name no unit: reported so they can be moved, never sent.
  const strayGtins: CanonicalFamily['strayGtins'] = []
  if (str(p.gtin) && !single && !(variants.length === 1 && subsOf(variants[0]).length <= 1))
    strayGtins.push({ level: 'product', id: p.id, gtin: cleanGtin(str(p.gtin)!), children: units.length })
  for (const v of variants)
    if (str(v.gtin) && subsOf(v).length > 1) strayGtins.push({ level: 'variant', id: v.id, gtin: cleanGtin(str(v.gtin)!), children: subsOf(v).length })

  const media = images(p.media_images)
  const legacy = images(list(p.product_images).sort((a, b) => Number(!!b?.is_primary) - Number(!!a?.is_primary)))
  const keywords = [...list(p.ai_keywords), ...list(p.ai_search_tags), ...list(p.meta_keywords)].map(str).filter((k): k is string => !!k)

  return {
    productId: p.id,
    sku: str(p.sku) ?? '',
    name: str(p.name) ?? '',
    slug: str(p.slug),
    brandId: str(p.brand_id),
    brand: str(brand.name),
    categoryId: str(p.category_id),
    categoryPath: chain.map(c => c.name).reverse(),
    categoryIds: chain.map(c => c.id),
    description: str(p.description) ?? str(p.ai_description),
    shortDescription: str(p.short_description),
    highlights: buildProductHighlights(p),
    keywords: [...new Set(keywords)],
    hsn: str(p.hsn_code)?.replace(/\s/g, '') ?? null,
    gstRate: num(p.gst_percentage),
    countryOfOrigin: coo,
    manufacturer: maker.party,
    packer: packer.party,
    importer: importer.party,
    consumerCare: care,
    netQuantity: num(p.net_quantity),
    netQuantityUnit: str(p.net_quantity_unit),
    itemWeightKg: num(p.weight) && num(p.weight)! > 0 ? num(p.weight) : null,
    dimensions: str(p.dimensions),
    partNumber: str(p.brand_part_number),
    modelNumber: attributes.model_number ?? null,
    warrantyMonths: num(p.warranty_months),
    warrantyType: str(p.warranty_type),
    safetyWarnings: str(p.safety_warnings),
    inventorySync: !!p.inventory_sync,
    condition: str(p.condition) ?? 'new',
    isDigital: !!p.is_digital,
    active,
    attributes,
    sources,
    axes,
    images: media.length ? media : legacy,
    units,
    specs: flat(specs),
    strayGtins,
  }
}

/** Category-wide values from a Conversions rule fill what the product leaves empty. */
export function withDefaults(f: CanonicalFamily, defaults: Record<string, string>): CanonicalFamily {
  const add = Object.entries(defaults).filter(([k, v]) => ATTRIBUTE_BY_KEY[k] && v && !f.attributes[k])
  if (!add.length) return f
  const attributes = { ...f.attributes }
  const sources = { ...f.sources }
  for (const [k, v] of add) {
    const val = normaliseValue(ATTRIBUTE_BY_KEY[k], v)
    if (!val) continue
    attributes[k] = val
    sources[k] = 'category'
  }
  return { ...f, attributes, sources }
}
