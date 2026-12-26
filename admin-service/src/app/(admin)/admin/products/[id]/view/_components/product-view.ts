// Shared types and helpers for the product view page.
import { optionUnits, type OptionUnits } from '@/lib/catalog/option-units'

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

/** The units every listed line sells in, from the units the product came with. A digital product has none: it sells as one piece. */
export const unitsOnPage = (p: any): OptionUnits | null =>
  p.is_digital || !p.product_units ? null : optionUnits(p.product_units, shownVariants(p).map(v => ({ id: v.id, subs: variantSubsShown(v) })))

/** What can be sold: a variant without sub-variants, or each of its sub-variants. */
export const soldLines = (variants: any[]): any[] => variants.flatMap(v => (variantSubsShown(v).length ? variantSubsShown(v) : [v]))

export const pricesDiffer = (lines: any[]) => new Set(lines.map(l => Number(l.price) || 0)).size > 1

export function shelfFor(rows: ShelfRow[], variantId: string | null, subVariantId: string | null) {
  return rows.filter(
    r =>
      (variantId ? r.variant_id === variantId : r.variant_id === null) &&
      (subVariantId ? r.sub_variant_id === subVariantId : r.sub_variant_id === null)
  )
}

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
