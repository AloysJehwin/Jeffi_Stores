// Selling-unit inheritance, shared by the web apps, document-service and the app (metro watches this package).
// A product's selling units (product_units rows) apply to every variant and sub-variant. A variant with rows of its
// own replaces them as a whole set, and a sub-variant with its own rows replaces its variant's: the most specific
// level that has rows wins, and the other levels are ignored for that line. Removing the overrides falls back to the
// parent's set. unitScopeSql is the same rule for SQL; keep the two in step (tests/selling-units.test.ts).

export type UnitLevel = 'sub_variant' | 'variant' | 'product'

export interface UnitScopeRow {
  variant_id?: string | null
  sub_variant_id?: string | null
  unit: string
  is_base?: boolean | null
  factor?: string | number | null
}

export const unitLevelOf = (r: UnitScopeRow): UnitLevel =>
  r.sub_variant_id ? 'sub_variant' : r.variant_id ? 'variant' : 'product'

/** The level whose rows a line uses, or null when there are none. Pass the variant with a sub-variant. */
export function unitLevelInForce(
  rows: UnitScopeRow[],
  variantId?: string | null,
  subVariantId?: string | null
): UnitLevel | null {
  if (subVariantId && rows.some(r => r.sub_variant_id === subVariantId)) return 'sub_variant'
  if (variantId && rows.some(r => !r.sub_variant_id && r.variant_id === variantId)) return 'variant'
  if (rows.some(r => !r.sub_variant_id && !r.variant_id)) return 'product'
  return null
}

const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
// The default unit first: is_base, then the smallest factor, then the name. Same order as unitDefaultOrderSql.
const byDefault = (a: UnitScopeRow, b: UnitScopeRow) =>
  Number(!!b.is_base) - Number(!!a.is_base) || (Number(a.factor) || 0) - (Number(b.factor) || 0) || byName(a.unit, b.unit)

/** The units a line can be sold in: the winning level's whole set, default unit first. */
export function unitsInForce<T extends UnitScopeRow>(
  rows: T[],
  variantId?: string | null,
  subVariantId?: string | null
): T[] {
  const level = unitLevelInForce(rows, variantId, subVariantId)
  if (!level) return []
  return rows
    .filter(r =>
      level === 'sub_variant'
        ? r.sub_variant_id === subVariantId
        : level === 'variant'
          ? !r.sub_variant_id && r.variant_id === variantId
          : !r.sub_variant_id && !r.variant_id
    )
    .sort(byDefault)
}

/** A unit by name (any case) from the set in force; with no name, the default. Null when the set lacks it. */
export function unitInForce<T extends UnitScopeRow>(
  rows: T[],
  variantId?: string | null,
  subVariantId?: string | null,
  name?: string | null
): T | null {
  const set = unitsInForce(rows, variantId, subVariantId)
  const want = name?.trim().toLowerCase()
  if (!want || want === 'unit') return set[0] ?? null
  return set.find(r => r.unit.toLowerCase() === want) ?? null
}

const holdsOne = (u: UnitScopeRow) => Number(u.factor) === 1

/**
 * The pack a line is sold by when nobody names a unit: the default unit of its set, as on the product page. Null when that
 * holds one piece (or one metre, m², litre, kg), or the product has no units: such a line is one of it.
 */
export function defaultPack<T extends UnitScopeRow>(rows: T[], variantId?: string | null, subVariantId?: string | null): T | null {
  const [first] = unitsInForce(rows, variantId, subVariantId)
  return first && !holdsOne(first) ? first : null
}

/**
 * SQL that is true when product_units row `pu` belongs to the set in force for a line. The arguments are SQL
 * expressions (columns, `$n` or NULL); each is cast to uuid, so don't also use the same `$n` as text in the query.
 */
export function unitScopeSql(pu: string, product: string, variant: string, subVariant: string): string {
  const v = `(${variant})::uuid`
  const s = `(${subVariant})::uuid`
  return `(${pu}.product_id = (${product})::uuid AND CASE
      WHEN ${s} IS NOT NULL AND EXISTS (SELECT 1 FROM product_units us_ WHERE us_.sub_variant_id = ${s})
        THEN ${pu}.sub_variant_id = ${s}
      WHEN ${v} IS NOT NULL AND EXISTS (SELECT 1 FROM product_units uv_ WHERE uv_.variant_id = ${v} AND uv_.sub_variant_id IS NULL)
        THEN ${pu}.sub_variant_id IS NULL AND ${pu}.variant_id = ${v}
      ELSE ${pu}.sub_variant_id IS NULL AND ${pu}.variant_id IS NULL END)`
}

/** ORDER BY terms that put the default unit of a set first, as unitsInForce does. */
export const unitDefaultOrderSql = (pu = 'pu') => `${pu}.is_base DESC, ${pu}.factor ASC, ${pu}.unit COLLATE "C" ASC`

const MEASURED_IN: Record<string, string> = { length: 'm', area: 'm²', volume: 'L', weight: 'kg' }

interface NamedUnit extends UnitScopeRow {
  display_label?: string | null
  dimension?: string | null
}

/**
 * What the content of a unit is counted in, the "pc" of "1 box = 10 pc": the single unit of its own set, else pc, m, m²,
 * L or kg. Null for a unit that holds one.
 */
export function contentLabel(set: NamedUnit[], sold: NamedUnit | null): string | null {
  if (!sold || Number(sold.factor ?? 1) === 1) return null
  const single = set.find(u => holdsOne(u) && u.unit !== sold.unit)
  return single?.display_label ?? single?.unit ?? MEASURED_IN[sold.dimension ?? ''] ?? 'pc'
}

/** What one selling unit costs: the price typed for one piece, metre, m², litre or kg times what the unit holds. */
export const sellingUnitPrice = (price: number, factor: string | number | null | undefined): number =>
  price * (factor == null ? 1 : Number(factor))
