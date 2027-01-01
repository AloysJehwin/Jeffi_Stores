// Shared types and helpers for the product view page.
import { productUnits } from '@/lib/catalog/option-units'
import { codeLabel, type CodeTranslator } from '@/lib/i18n/code-label'
import { round3 } from '@/lib/shared/number-display'

/** The picture's frame: a square on phones; beside the cards as high as they are. */
export const PICTURE = 'aspect-square lg:aspect-auto lg:min-h-64 lg:grow'

export type ShelfRow = {
  location_display_code: string
  quantity: number
  variant_id: string | null
  sub_variant_id: string | null
}

export type HeldDraft = { ownerName: string; href: string }

// Sub-variants belong to a variant only while its "Has sub-variants" is on (an active
// sub-variant also counts: rows added outside a publish do not set the flag). Rows left
// behind by a turned-off toggle are not shown.
export function variantSubsShown(v: any): any[] {
  const subs: any[] = Array.isArray(v?.sub_variants) ? v.sub_variants : []
  return v?.sub_variant_type_on || subs.some(sv => sv?.is_active !== false) ? subs : []
}

/** The variants the page lists. */
export const shownVariants = (p: any): any[] => (p.has_variants && Array.isArray(p.product_variants) ? p.product_variants : [])

/** The units every listed line sells in. */
export const unitsOnPage = (p: any) => productUnits(p, shownVariants(p).map(v => ({ id: v.id, subs: variantSubsShown(v) })))

/** What can be sold: a variant without sub-variants, or each of its sub-variants. */
export const soldLines = (variants: any[]): any[] => variants.flatMap(v => (variantSubsShown(v).length ? variantSubsShown(v) : [v]))

export function shelfFor(rows: ShelfRow[], variantId: string | null, subVariantId: string | null) {
  return rows.filter(
    r =>
      (variantId ? r.variant_id === variantId : r.variant_id === null) &&
      (subVariantId ? r.sub_variant_id === subVariantId : r.sub_variant_id === null)
  )
}

/** Each shelf once, with the pieces of every variant kept there. */
export function shelfTotals(rows: ShelfRow[]): ShelfRow[] {
  const by = new Map<string, ShelfRow>()
  for (const r of rows) {
    const had = by.get(r.location_display_code)?.quantity ?? 0
    by.set(r.location_display_code, { ...r, variant_id: null, sub_variant_id: null, quantity: had + (Number(r.quantity) || 0) })
  }
  return [...by.values()]
}

/** Each option or sub-option's stock against its own shelves, to the thousandth: what waits for a shelf, and what
 *  shelves hold beyond the stock. A shelf row of no listed option counts as beyond it. */
export function placement(p: any, rows: ShelfRow[]) {
  const key = (v: string | null, s: string | null) => `${v ?? ''}|${s ?? ''}`
  const left = new Map<string, number>()
  if (!p.has_variants) left.set(key(null, null), Number(p.inventory_quantity) || 0)
  for (const v of shownVariants(p)) {
    const subs = variantSubsShown(v)
    if (!subs.length) left.set(key(v.id, null), Number(v.inventory_quantity) || 0)
    for (const sv of subs) left.set(key(v.id, sv.id), Number(sv.inventory_quantity) || 0)
  }
  for (const r of rows) {
    const k = key(r.variant_id, r.sub_variant_id)
    left.set(k, (left.get(k) ?? 0) - (Number(r.quantity) || 0))
  }
  let waiting = 0
  let over = 0
  for (const d of left.values()) {
    const n = round3(d)
    if (n > 0) waiting += n
    else over -= n
  }
  return { waiting: round3(waiting), over: round3(over) }
}

/** Pieces in stock: for a product with variants, theirs together. */
export const stockQty = (p: any) => (p.has_variants ? Number(p.variant_inventory_total || 0) : Number(p.inventory_quantity || 0))

/** A stored code in the product form's word; the store's own package codes have none and stay as typed. */
export const word = (t: CodeTranslator, at: string, code: string | null | undefined, prefix = '') => (code ? codeLabel(t, `productForm.${at}`, prefix + code, code) : '')

export const primaryImage = (images: any[]) => images.find((i: any) => i.is_primary) || images[0] || null

export const listOrNull = (v: unknown) => (Array.isArray(v) && v.length ? v.join(', ') : null)

// Prefer the explicit product discount_pct; otherwise derive it from MRP vs selling price.
export function discountPct(p: any): number {
  const selling = Number(p.has_variants ? p.variant_min_price : p.base_price) || 0
  const mrp = Number(p.mrp) || 0
  return p.discount_pct != null && Number(p.discount_pct) > 0
    ? Number(p.discount_pct)
    : mrp > 0 && mrp > selling
      ? Math.round(((mrp - selling) / mrp) * 100)
      : 0
}

export const RED = 'text-red-600 dark:text-red-400'
export const ORANGE = 'text-orange-600 dark:text-orange-400'
export const GREEN = 'text-green-600 dark:text-green-400'
