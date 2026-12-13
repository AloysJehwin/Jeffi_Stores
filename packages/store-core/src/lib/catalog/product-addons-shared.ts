// Paid services and warranty / guarantee plans offered with a product. Client-safe: no db.

export type AddonKind = 'service' | 'warranty'
export type CoverType = 'warranty' | 'guarantee'

export const ADDON_KINDS: readonly AddonKind[] = ['service', 'warranty']
export const ADDON_MAX_PER_KIND = 20
export const ADDON_DEFAULT_GST = 18
// SAC heading 9987: maintenance, repair and installation services. Editable per add-on.
export const ADDON_DEFAULT_SAC = '9987'
// GST 2.0 slabs (from 22 Sep 2025; the 12% and 28% slabs are gone).
export const ADDON_GST_SLABS = [0, 5, 18, 40] as const

/** `charge`: a document add-on (packing, delivery, a visit) that belongs to no product. */
export type SacKind = AddonKind | 'charge'

/** A SAC an add-on is commonly billed under; its description is `productAddons.sacCodes.<code>`. */
export interface SacSuggestion {
  code: string
  rate: number
  kinds: readonly SacKind[]
  /** Name words that rank it first. */
  words: readonly string[]
}

// Rates checked Dec 2026: 9987 / 998346 / 999293 / 997139 / 998540 / 996812 at 18%, unchanged by GST 2.0;
// goods transport (GTA) is 5% without ITC or 18% with it since 22 Sep 2025.
export const ADDON_SAC_SUGGESTIONS: readonly SacSuggestion[] = [
  { code: '998540', rate: 18, kinds: ['charge'], words: ['pack', 'box', 'wrap', 'crat', 'pallet'] },
  { code: '996812', rate: 18, kinds: ['charge'], words: ['courier', 'parcel', 'delivery', 'shipping', 'dispatch'] },
  { code: '996511', rate: 18, kinds: ['charge'], words: ['freight', 'transport', 'truck', 'lorry', 'cartage', 'delivery'] },
  { code: '998732', rate: 18, kinds: ['service', 'charge'], words: ['install', 'fitting', 'fit', 'mount', 'commission', 'setup', 'set up'] },
  { code: '998736', rate: 18, kinds: ['service', 'charge'], words: ['electrical', 'wiring', 'motor', 'panel'] },
  { code: '998739', rate: 18, kinds: ['service', 'charge'], words: ['install', 'assembly', 'assemble', 'fitting'] },
  { code: '998717', rate: 18, kinds: ['service', 'warranty', 'charge'], words: ['repair', 'service', 'maintenance', 'overhaul', 'amc'] },
  { code: '998719', rate: 18, kinds: ['service', 'warranty', 'charge'], words: ['amc', 'maintenance', 'contract', 'extended', 'protection', 'warranty'] },
  { code: '998711', rate: 18, kinds: ['service', 'charge'], words: ['repair', 'welding', 'fabricat'] },
  { code: '998346', rate: 18, kinds: ['service', 'charge'], words: ['test', 'calibrat', 'inspection', 'certif', 'pressure'] },
  { code: '999293', rate: 18, kinds: ['service', 'charge'], words: ['training', 'demo', 'demonstration'] },
  { code: '997139', rate: 18, kinds: ['warranty'], words: ['insurance', 'insured', 'damage', 'theft'] },
  { code: '9987', rate: 18, kinds: ['service', 'warranty', 'charge'], words: [] },
]

/** Suggestions for an add-on of this kind, the ones its name points at first. */
export function sacSuggestionsFor(kind: SacKind, name: string, query = ''): SacSuggestion[] {
  const n = name.toLowerCase()
  const q = query.trim().toLowerCase()
  const score = (x: SacSuggestion) => x.words.filter(w => n.includes(w)).length
  return ADDON_SAC_SUGGESTIONS.filter(x => x.kinds.includes(kind) && (!q || x.code.startsWith(q) || x.words.some(w => w.includes(q) || q.includes(w))))
    .map((x, i) => ({ x, i, s: score(x) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map(r => r.x)
}

/** One sellable leaf: a variant without sub-variants, or a sub-variant. Both null = the product itself. */
export interface AddonTarget {
  variant_id: string | null
  sub_variant_id: string | null
  enabled: boolean
  /** Own price incl. GST; null = the add-on's price. */
  price: number | null
}

export interface ProductAddon {
  id?: string
  kind: AddonKind
  name: string
  description: string | null
  /** Per unit, incl. GST. */
  price: number
  gst_rate: number
  hsn_code: string | null
  /** Taxed as part of the product (composite supply): its GST rate and HSN, not the add-on's own. */
  gst_from_product: boolean
  duration_months: number | null
  cover_type: CoverType | null
  per_unit: boolean
  applies_to_all: boolean
  is_active: boolean
  sort_order?: number
  targets: AddonTarget[]
  /** The product's GST, carried by loaded rows for gst_from_product. */
  product_gst_rate?: number | null
  product_hsn_code?: string | null
}

/** What the shopper sees for one leaf. */
export interface AddonOffer {
  id: string
  kind: AddonKind
  name: string
  description: string | null
  duration_months: number | null
  cover_type: CoverType | null
  per_unit: boolean
  /** Incl. GST, before the GST-off conversion. */
  price: number
  gst_rate: number
  hsn_code: string | null
}

/** A picked add-on priced for one line (snapshot written to order_item_addons). */
export interface ResolvedAddon {
  addon_id: string
  kind: AddonKind
  name: string
  description: string | null
  duration_months: number | null
  cover_type: CoverType | null
  hsn_code: string | null
  gst_rate: number
  /** Charged per unit (incl. GST when GST is on). */
  unit_price: number
  quantity: number
  total: number
}

/** An offer at the price the shopper pays. */
export type PricedOffer = AddonOffer & { charged_price: number }

const num = (v: unknown, d = 0) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : d
}
const round2 = (n: number) => Math.round(n * 100) / 100

/** The GST rate and HSN / SAC the add-on is billed at: the product's when it follows the product. */
export function addonTax(
  a: Pick<ProductAddon, 'gst_rate' | 'hsn_code'> & Partial<Pick<ProductAddon, 'gst_from_product' | 'product_gst_rate' | 'product_hsn_code'>>
): { gst_rate: number; hsn_code: string | null } {
  if (a.gst_from_product && a.product_gst_rate != null && Number.isFinite(Number(a.product_gst_rate)))
    return { gst_rate: num(a.product_gst_rate), hsn_code: a.product_hsn_code?.trim() || a.hsn_code || null }
  return { gst_rate: num(a.gst_rate, ADDON_DEFAULT_GST), hsn_code: a.hsn_code || null }
}

const sameLeaf = (t: { variant_id: string | null; sub_variant_id: string | null }, v: string | null, s: string | null) =>
  (t.variant_id ?? null) === (v ?? null) && (t.sub_variant_id ?? null) === (s ?? null)

/** The add-on's price for this leaf, or null when it is not offered there. */
export function addonPriceFor(
  addon: Pick<ProductAddon, 'price' | 'applies_to_all' | 'is_active' | 'targets'>,
  variantId: string | null,
  subVariantId: string | null
): number | null {
  if (!addon.is_active) return null
  const targets = addon.targets ?? []
  // A sub-variant falls back to its variant's row (rows saved before the variant gained sub-variants).
  const t =
    targets.find(x => sameLeaf(x, variantId, subVariantId)) ??
    (subVariantId ? targets.find(x => sameLeaf(x, variantId, null)) : undefined)
  if (t) return t.enabled ? num(t.price ?? addon.price) : null
  return addon.applies_to_all ? num(addon.price) : null
}

export function offersFor(addons: ProductAddon[], variantId: string | null, subVariantId: string | null): AddonOffer[] {
  const out: AddonOffer[] = []
  for (const a of addons) {
    if (!a.id) continue
    const price = addonPriceFor(a, variantId, subVariantId)
    if (price == null) continue
    out.push({
      id: a.id,
      kind: a.kind,
      name: a.name,
      description: a.description,
      duration_months: a.duration_months,
      cover_type: a.cover_type,
      per_unit: a.per_unit,
      price,
      ...addonTax(a),
    })
  }
  return out
}

/** Charged unit price: incl. GST when GST is on, ex-GST when it is off (as products are). */
export function addonChargedPrice(priceInclGst: number, gstRate: number, gstEnabled: boolean): number {
  if (gstEnabled || !(gstRate > 0)) return round2(priceInclGst)
  return round2(priceInclGst / (1 + gstRate / 100))
}

/** Units an add-on is charged for on a line: per unit for whole units, else once. */
export function addonQuantity(perUnit: boolean, lineQty: number, buyMode: string | null | undefined): number {
  if (!perUnit) return 1
  if (buyMode && buyMode !== 'unit') return 1
  return Math.max(1, Math.round(num(lineQty, 1)))
}

/** A warranty's length through the caller's coverYears / coverMonths messages. */
export function coverText(t: (key: 'coverYears' | 'coverMonths', values: { count: number }) => string, months: number | null | undefined): string | null {
  if (!months || months <= 0) return null
  return months % 12 === 0 ? t('coverYears', { count: months / 12 }) : t('coverMonths', { count: months })
}

/** Validates and normalises a staged list from the editor. Throws a message on bad input. */
export function normaliseAddons(input: unknown): ProductAddon[] {
  if (!Array.isArray(input)) return []
  const out: ProductAddon[] = []
  const perKind: Record<string, number> = {}
  for (const [i, raw] of input.entries()) {
    const r = (raw ?? {}) as Record<string, any>
    const kind: AddonKind = r.kind === 'warranty' ? 'warranty' : 'service'
    const name = String(r.name ?? '').trim().slice(0, 160)
    if (!name) continue
    perKind[kind] = (perKind[kind] ?? 0) + 1
    if (perKind[kind] > ADDON_MAX_PER_KIND) throw new Error(`At most ${ADDON_MAX_PER_KIND} ${kind === 'warranty' ? 'warranty plans' : 'services'} per product`)
    const price = round2(num(r.price, NaN))
    if (!Number.isFinite(price) || price < 0) throw new Error(`${name}: enter a price of 0 or more`)
    const gst = num(r.gst_rate, ADDON_DEFAULT_GST)
    if (gst < 0 || gst > 40) throw new Error(`${name}: GST must be between 0 and 40%`)
    const months = r.duration_months === '' || r.duration_months == null ? null : Math.round(num(r.duration_months, NaN))
    if (months != null && !(months > 0 && months <= 240)) throw new Error(`${name}: cover must be 1 to 240 months`)
    if (kind === 'warranty' && months == null) throw new Error(`${name}: enter how many months the cover lasts`)
    const targets: AddonTarget[] = []
    const seen = new Set<string>()
    for (const t of Array.isArray(r.targets) ? r.targets : []) {
      const v = t?.variant_id ? String(t.variant_id) : null
      const s = t?.sub_variant_id ? String(t.sub_variant_id) : null
      const key = `${v}|${s}`
      if (seen.has(key)) continue
      seen.add(key)
      const tp = t?.price === '' || t?.price == null ? null : round2(num(t.price, NaN))
      if (tp != null && !(tp >= 0)) throw new Error(`${name}: a variant price must be 0 or more`)
      targets.push({ variant_id: v, sub_variant_id: s, enabled: t?.enabled !== false, price: tp })
    }
    out.push({
      id: typeof r.id === 'string' && /^[0-9a-f-]{36}$/i.test(r.id) ? r.id : undefined,
      kind,
      name,
      description: String(r.description ?? '').trim().slice(0, 2000) || null,
      price,
      gst_rate: round2(gst),
      hsn_code: String(r.hsn_code ?? '').trim().slice(0, 20) || null,
      gst_from_product: r.gst_from_product === true,
      duration_months: months,
      cover_type: kind === 'warranty' ? (r.cover_type === 'guarantee' ? 'guarantee' : 'warranty') : null,
      per_unit: r.per_unit !== false,
      applies_to_all: r.applies_to_all !== false,
      is_active: r.is_active !== false,
      sort_order: i,
      targets,
    })
  }
  return out
}
