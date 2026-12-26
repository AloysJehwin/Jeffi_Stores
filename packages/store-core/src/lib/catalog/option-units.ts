// Which selling units every variant and sub-variant of a product sells in, and whether they are all the same: the product's
// page in the admin says them once, or on each line. Which set counts for a line is unitsInForce's rule.
import { unitLevelInForce, unitsInForce, type UnitScopeRow } from '@jeffi/api-contracts/src/selling-units'
import { normUnit } from './selling-unit'

export interface UnitRule {
  rule_type: string
  config: any
  is_active?: boolean | null
}

/** A product_units row with its rules, as loadProductUnits reads it. */
export interface ProductUnitRow extends UnitScopeRow {
  id?: string
  factor: string | number
  dimension?: string | null
  conversion_meta?: Record<string, any> | null
  display_label?: string | null
  is_purchase_default?: boolean | null
  price_override?: string | number | null
  min_qty?: string | number | null
  max_qty?: string | number | null
  qty_step?: string | number | null
  rules?: UnitRule[] | null
}

export interface LineUnits {
  /** Whose rows these are: the line's own, its variant's or the product's. Null when there are none. */
  from: 'own' | 'variant' | 'product' | null
  /** The whole set, default unit first. */
  units: ProductUnitRow[]
}

export interface VariantUnits extends LineUnits {
  variantId: string
  /** One set stands for the variant: it has no sub-variants, or they all sell in the same. */
  same: boolean
  subs: (LineUnits & { subVariantId: string })[]
}

export interface OptionUnits {
  /** Every line that can be sold has the same set, and `units` is that set. Else `units` is the product's own. */
  shared: boolean
  units: ProductUnitRow[]
  variants: VariantUnits[]
}

const num = (v: unknown) => (v == null || v === '' ? null : Number(v))

/** What a set says, as one text: equal when unit, content, name, limits, defaults, price and the rules switched on agree. */
export const unitSetKey = (units: ProductUnitRow[]): string =>
  JSON.stringify(
    units.map(u => {
      const size = u.conversion_meta?.custom_unit ? u.conversion_meta : null
      return [
        u.unit.trim().toLowerCase(), num(u.factor), u.dimension || 'count', u.display_label?.trim() || null,
        size && [size.dim_unit, num(size.length), num(size.width), num(size.height)],
        num(u.min_qty) ?? 1, num(u.max_qty), num(u.qty_step) ?? 1, !!u.is_purchase_default, num(u.price_override),
        (u.rules ?? []).filter(r => r.is_active !== false).map(r => JSON.stringify([r.rule_type, r.config])).sort(),
      ]
    })
  )

const PIECE = unitSetKey([{ unit: 'pc', factor: 1 }])

/** Sold by the single piece and nothing to add: no other unit, name, limit or rule. A price and a stock figure mean the piece anyway. */
export const byThePiece = (units: ProductUnitRow[]): boolean =>
  !units.length ||
  unitSetKey(units.map(u => ({ ...u, unit: normUnit(u.unit), display_label: normUnit(u.display_label) === 'pc' ? null : u.display_label, is_purchase_default: false, price_override: null }))) === PIECE

/** A price that stands for several lines reads "From" when they cost different amounts. */
export const pricesDiffer = (lines: { price?: unknown }[]): boolean => new Set(lines.map(l => Number(l.price) || 0)).size > 1

const alike = (lines: LineUnits[]) => new Set(lines.map(l => unitSetKey(l.units))).size < 2

/**
 * The units of every line of a product. `variants` are the ones shown, each with the sub-variants to pick from: a variant
 * with sub-variants isn't sold by itself, so only they count.
 */
export function optionUnits(rows: ProductUnitRow[], variants: { id: string; subs?: { id: string }[] }[] = []): OptionUnits {
  const line = (variantId?: string, subId?: string): LineUnits => {
    const level = unitLevelInForce(rows, variantId, subId)
    const own = level === (subId ? 'sub_variant' : 'variant')
    return { from: own ? 'own' : (level as LineUnits['from']), units: unitsInForce(rows, variantId, subId) }
  }
  const lines = variants.map((v): VariantUnits => {
    const subs = (v.subs ?? []).map(s => ({ subVariantId: s.id, ...line(v.id, s.id) }))
    const same = alike(subs)
    // The set its sub-variants share stands on the variant, "from the product" only when they all take it from there.
    const shown = !subs.length || !same ? line(v.id) : { units: subs[0].units, from: subs.every(s => s.from === 'product') ? 'product' as const : subs[0].from && 'own' as const }
    return { variantId: v.id, same, subs, ...shown }
  })
  const shared = lines.every(l => l.same) && alike(lines)
  return { shared, units: shared && lines.length ? lines[0].units : line().units, variants: lines }
}

/** The units of the lines a screen lists, from a product answer with product_units. Null for a digital product: it sells as one piece. */
export const productUnits = (
  p: { is_digital?: boolean | null; product_units?: ProductUnitRow[] | null },
  variants: { id: string; subs?: { id: string }[] }[] = []
): OptionUnits | null => (p.is_digital || !p.product_units ? null : optionUnits(p.product_units, variants))
