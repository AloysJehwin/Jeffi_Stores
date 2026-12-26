import { queryMany } from '@/lib/shared/db'
import { unitDefaultOrderSql, unitInForce, unitsInForce } from '@jeffi/api-contracts/src/selling-units'
import type { ProductUnitRow } from './option-units'
import type { SellingUnit } from './selling-unit'

export interface UnitLineRef {
  productId?: string | null
  variantId?: string | null
  subVariantId?: string | null
  /** The selling unit bought in; omitted → the default (is_base) unit. */
  unit?: string | null
}

/**
 * Pieces per selling unit for each line (a "set of 10" → 10). Weight, dimensions and stock are per piece, so
 * anything physical multiplies by this. The set in force is the most specific level with units
 * (@jeffi/api-contracts selling-units); only count units convert — length/weight units and unknown lines are 1.
 */
export async function piecesPerUnit(input: UnitLineRef[]): Promise<number[]> {
  return (await sellingUnitsFor(input)).map(u => u.factor)
}

// Fill in the product (and the variant of a sub-variant) for lines that came with only a child id.
async function withOwners(input: UnitLineRef[]): Promise<UnitLineRef[]> {
  const subs = input.filter(l => l.subVariantId && (!l.productId || !l.variantId)).map(l => l.subVariantId!)
  const vars = input.filter(l => !l.productId && !l.subVariantId && l.variantId).map(l => l.variantId!)
  if (!subs.length && !vars.length) return input
  const owners = await queryMany<{ id: string; product_id: string; variant_id: string | null }>(
    `SELECT id, product_id, NULL::uuid AS variant_id FROM product_variants WHERE id = ANY($1::uuid[])
     UNION ALL SELECT id, product_id, variant_id FROM product_sub_variants WHERE id = ANY($2::uuid[])`,
    [vars, subs]
  ).catch(() => [])
  return input.map(l => {
    const o = owners.find(o => o.id === (l.subVariantId || l.variantId))
    return o ? { ...l, productId: l.productId || o.product_id, variantId: l.variantId || o.variant_id } : l
  })
}

/**
 * The resolved selling unit per line: its name (null when none is configured) and pieces per unit. For a line that names
 * none and was charged as one piece ask `unnamed` 'piece': then it is one, whatever the default unit holds.
 */
export async function sellingUnitsFor(input: UnitLineRef[], unnamed: 'default' | 'piece' = 'default'): Promise<{ unit: string | null; factor: number }[]> {
  const lines = await withOwners(input)
  const productIds = [...new Set(lines.map(l => l.productId).filter(Boolean))] as string[]
  if (!productIds.length) return lines.map(() => ({ unit: null, factor: 1 }))
  const rows = await queryMany<{
    product_id: string; variant_id: string | null; sub_variant_id: string | null
    unit: string; factor: string | number; is_base: boolean; dimension: string | null
  }>(
    `SELECT product_id, variant_id, sub_variant_id, unit, factor, is_base, dimension
       FROM product_units WHERE product_id = ANY($1::uuid[])`,
    [productIds]
  ).catch(() => [])
  return lines.map(l => {
    const own = rows.filter(r => r.product_id === l.productId)
    if (unnamed === 'piece' && (!l.unit || l.unit === 'unit')) {
      return { unit: unitsInForce(own, l.variantId, l.subVariantId).find(u => Number(u.factor) === 1)?.unit ?? null, factor: 1 }
    }
    const row = unitInForce(own, l.variantId, l.subVariantId, l.unit) ?? unitInForce(own, l.variantId, l.subVariantId)
    const f = Number(row?.factor)
    return { unit: row?.unit ?? null, factor: row && (row.dimension ?? 'count') === 'count' && f > 0 ? f : 1 }
  })
}

/** Every selling unit of a product with its rules, all levels: optionUnits says which line sells in which. */
export async function loadProductUnits(productId: string): Promise<ProductUnitRow[]> {
  return queryMany<ProductUnitRow>(
    `SELECT pu.id, pu.variant_id, pu.sub_variant_id, pu.unit, pu.factor, pu.dimension, pu.conversion_meta, pu.display_label, pu.is_base,
            pu.is_purchase_default, pu.price_override, pu.min_qty, pu.max_qty, pu.qty_step,
            COALESCE((SELECT json_agg(json_build_object('rule_type', r.rule_type, 'config', r.config, 'is_active', r.is_active)
                                      ORDER BY r.priority, r.created_at)
                        FROM product_unit_rules r WHERE r.product_unit_id = pu.id), '[]'::json) AS rules
       FROM product_units pu WHERE pu.product_id = $1 ORDER BY ${unitDefaultOrderSql('pu')}`,
    [productId]
  )
}

interface ChainRow {
  variant_id: string | null
  sub_variant_id: string | null
  unit: string
  is_base: boolean
  factor?: string | number | null
}

/**
 * Every unit a document line can be sold in: the set in force (the most specific level with units, as a whole).
 * The default comes first and is the only one flagged is_base.
 */
export function resolveUnitChain<T extends ChainRow>(
  rows: T[],
  variantId?: string | null,
  subVariantId?: string | null
): (T & { is_base: boolean })[] {
  return unitsInForce(rows, variantId, subVariantId).map((u, i) => ({ ...u, is_base: i === 0 }))
}

export interface LineUnit {
  unit: string
  label: string
  /** Pieces per unit (count units); measured units keep their factor but don't multiply quantities. */
  factor: number
  dimension: string
  minQty: number
  maxQty: number | null
  qtyStep: number
  isDefault: boolean
}

/** resolveUnitChain for many lines in one query, shaped for agents and APIs. */
export async function unitChainsFor(
  lines: { productId: string; variantId?: string | null; subVariantId?: string | null }[]
): Promise<LineUnit[][]> {
  const productIds = [...new Set(lines.map(l => l.productId).filter(Boolean))]
  if (!productIds.length) return lines.map(() => [])
  const rows = await queryMany<{
    product_id: string
    variant_id: string | null
    sub_variant_id: string | null
    unit: string
    display_label: string | null
    factor: string
    dimension: string | null
    is_base: boolean
    min_qty: string
    max_qty: string | null
    qty_step: string
  }>(
    `SELECT product_id::text, variant_id::text, sub_variant_id::text, unit, display_label, factor::text,
            dimension, is_base, min_qty::text, max_qty::text, qty_step::text
       FROM product_units WHERE product_id = ANY($1::uuid[])`,
    [productIds]
  )
  return lines.map(l =>
    resolveUnitChain(
      rows.filter(r => r.product_id === l.productId),
      l.variantId,
      l.subVariantId
    ).map(r => ({
      unit: r.unit,
      label: r.display_label || r.unit,
      factor: Number(r.factor) || 1,
      dimension: r.dimension || 'count',
      minQty: Number(r.min_qty) || 0,
      maxQty: r.max_qty == null ? null : Number(r.max_qty),
      qtyStep: Number(r.qty_step) || 1,
      isDefault: r.is_base,
    }))
  )
}

/** A LineUnit in the shape selling-unit.ts validates and converts. */
export function asSellingUnit(u: LineUnit): SellingUnit {
  return { unit: u.unit, factor: u.factor, dimension: u.dimension, qty_step: u.qtyStep, min_qty: u.minQty, max_qty: u.maxQty }
}
