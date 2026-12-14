import { ATTRIBUTES } from '../attributes'
import { AXIS_KINDS, type CanonicalFamily, type CanonicalUnit } from '../types'

// The left column of a field map: every value the standard knows for a unit, under a stable key.
// `attr:<key>` standard attributes, `axis:<kind>` variation values, `spec:<name>` the product's
// specifications as written, `uattr:<name>` variant and sub-variant attributes.

export type OurGroup = 'identity' | 'price' | 'compliance' | 'parcel' | 'attribute' | 'variation' | 'spec' | 'unit' | 'store'

export interface OurField {
  key: string
  label: string
  group: OurGroup
}

const BASE: OurField[] = [
  { key: 'brand', label: 'Brand', group: 'identity' },
  { key: 'name', label: 'Product name', group: 'identity' },
  { key: 'title', label: 'Listing title', group: 'identity' },
  { key: 'description', label: 'Description', group: 'identity' },
  { key: 'short_description', label: 'Short description', group: 'identity' },
  { key: 'category', label: 'Category (nearest)', group: 'identity' },
  { key: 'keywords', label: 'Search keywords', group: 'identity' },
  { key: 'sku', label: 'SKU', group: 'identity' },
  { key: 'gtin', label: 'Barcode (GTIN) of the unit', group: 'identity' },
  { key: 'mpn', label: 'Part number', group: 'identity' },
  { key: 'model_number', label: 'Model number', group: 'identity' },
  { key: 'hsn', label: 'HSN code', group: 'identity' },
  { key: 'price', label: 'Selling price', group: 'price' },
  { key: 'mrp', label: 'MRP', group: 'price' },
  { key: 'gst_rate', label: 'GST %', group: 'price' },
  { key: 'manufacturer.name', label: 'Manufacturer name', group: 'compliance' },
  { key: 'manufacturer.address', label: 'Manufacturer address', group: 'compliance' },
  { key: 'packer.name', label: 'Packer name', group: 'compliance' },
  { key: 'packer.address', label: 'Packer address', group: 'compliance' },
  { key: 'importer.name', label: 'Importer name', group: 'compliance' },
  { key: 'importer.address', label: 'Importer address', group: 'compliance' },
  { key: 'origin', label: 'Country of origin', group: 'compliance' },
  { key: 'consumer_care', label: 'Customer care', group: 'compliance' },
  { key: 'net_quantity', label: 'Net quantity', group: 'compliance' },
  { key: 'warranty', label: 'Warranty', group: 'compliance' },
  { key: 'weight_g', label: 'Weight (g)', group: 'parcel' },
  { key: 'length_cm', label: 'Length (cm)', group: 'parcel' },
  { key: 'breadth_cm', label: 'Breadth (cm)', group: 'parcel' },
  { key: 'height_cm', label: 'Height (cm)', group: 'parcel' },
  { key: 'axis:any', label: 'Variation values (all)', group: 'variation' },
  { key: 'business.name', label: 'Your business name', group: 'store' },
  { key: 'business.address', label: 'Your business address', group: 'store' },
]

const AXIS_LABEL = (k: string) => `Variation: ${k}`

/** Every field a store can map from; specs and unit attributes are those the catalogue actually has. */
export function ourFields(found: { specs?: string[]; unitAttributes?: string[] } = {}): OurField[] {
  return [
    ...BASE,
    ...ATTRIBUTES.map(a => ({ key: `attr:${a.key}`, label: a.label, group: 'attribute' as const })),
    ...AXIS_KINDS.filter(k => k !== 'other').map(k => ({ key: `axis:${k}`, label: AXIS_LABEL(k), group: 'variation' as const })),
    ...(found.specs ?? []).map(s => ({ key: `spec:${s}`, label: `Spec: ${s}`, group: 'spec' as const })),
    ...(found.unitAttributes ?? []).map(s => ({ key: `uattr:${s}`, label: `Variant attribute: ${s}`, group: 'unit' as const })),
  ]
}

export const isOurFieldKey = (k: string) =>
  BASE.some(f => f.key === k) || /^(attr|axis|spec|uattr):\S.{0,99}$/.test(k)

export interface ValueContext {
  business?: { name: string | null; address: string | null } | null
  /** The unit's listing title, when the converter made one. */
  title?: string | null
}

const put = (out: Record<string, string>, k: string, v: unknown) => {
  if (v == null) return
  const s = String(v).trim()
  if (s) out[k] = s
}
const lc = (s: string) => s.trim().toLowerCase()

/** Our values for one unit (or, with no unit, the family's own values only). */
export function unitValues(f: CanonicalFamily, u: CanonicalUnit | null, cx: ValueContext = {}): Record<string, string> {
  const out: Record<string, string> = {}
  put(out, 'brand', f.brand)
  put(out, 'name', f.name)
  put(out, 'title', cx.title)
  put(out, 'description', f.description)
  put(out, 'short_description', f.shortDescription)
  put(out, 'category', f.categoryPath[f.categoryPath.length - 1])
  put(out, 'keywords', f.keywords.join(', '))
  put(out, 'model_number', f.modelNumber)
  put(out, 'hsn', f.hsn)
  put(out, 'gst_rate', f.gstRate)
  put(out, 'manufacturer.name', f.manufacturer.name)
  put(out, 'manufacturer.address', f.manufacturer.address)
  put(out, 'packer.name', f.packer.name)
  put(out, 'packer.address', f.packer.address)
  put(out, 'importer.name', f.importer.name)
  put(out, 'importer.address', f.importer.address)
  put(out, 'origin', f.countryOfOrigin)
  put(out, 'consumer_care', f.consumerCare)
  if (f.netQuantity) put(out, 'net_quantity', `${f.netQuantity}${f.netQuantityUnit ? ` ${f.netQuantityUnit}` : ''}`)
  if (f.warrantyMonths) put(out, 'warranty', `${f.warrantyMonths} months${f.warrantyType ? ` ${f.warrantyType}` : ''}`)
  put(out, 'business.name', cx.business?.name)
  put(out, 'business.address', cx.business?.address)
  for (const [k, v] of Object.entries(f.attributes)) put(out, `attr:${k}`, v)
  for (const [k, v] of Object.entries(f.specs ?? {})) put(out, `spec:${k}`, v)
  put(out, 'mpn', f.partNumber)
  if (!u) return out

  put(out, 'sku', u.sku)
  put(out, 'gtin', u.gtin)
  put(out, 'mpn', u.mpn ?? f.partNumber)
  put(out, 'price', u.price)
  put(out, 'mrp', u.mrp)
  put(out, 'weight_g', u.weightGrams)
  put(out, 'length_cm', u.lengthCm)
  put(out, 'breadth_cm', u.breadthCm)
  put(out, 'height_cm', u.heightCm)
  put(out, 'axis:any', u.values.filter(Boolean).join(' '))
  f.axes.forEach((a, i) => put(out, `axis:${a.kind}`, u.values[i]))
  for (const [k, v] of Object.entries(u.attributes)) put(out, `uattr:${k}`, v)
  return out
}

/** A value by key; `spec:` and `uattr:` names match whatever their case. */
export function valueOf(values: Record<string, string>, key: string): string | null {
  if (values[key]) return values[key]
  const m = key.match(/^(spec|uattr):(.+)$/)
  if (!m) return null
  const want = `${m[1]}:${lc(m[2])}`
  for (const [k, v] of Object.entries(values)) if (k.startsWith(`${m[1]}:`) && `${m[1]}:${lc(k.slice(m[1].length + 1))}` === want) return v
  return null
}
