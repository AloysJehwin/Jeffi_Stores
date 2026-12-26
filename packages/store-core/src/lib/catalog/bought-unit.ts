import { queryMany } from '@/lib/shared/db'
import { packOnlyUnit, unitInForce } from '@jeffi/api-contracts/src/selling-units'
import { toSellingUnit, type SellingUnit } from '@/lib/catalog/selling-unit'

// What a cart or order line is bought in. The server decides, whoever asks: the product page names the unit, but a
// card's quick add, the wishlist, the app or a cart from before may not, and a product sold only by the box has no
// price for a piece of it.

export interface UnitRequest {
  productId: string
  variantId?: string | null
  subVariantId?: string | null
  buyMode?: string | null
  buyUnit?: string | null
}

export interface SoldUnit extends SellingUnit {
  display_label: string | null
  is_base: boolean
}

export interface BoughtUnit {
  /** The unit's name for both of a line's columns; 'unit' and null for one piece. */
  buyMode: string
  buyUnit: string | null
  unit: SoldUnit | null
  /** Nobody named a unit of this product: the server took its pack. */
  chosen: boolean
}

interface UnitRow {
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  unit: string
  display_label: string | null
  factor: string
  dimension: string
  is_base: boolean
  min_qty: string
  max_qty: string | null
  qty_step: string
}

const named = (name: string | null | undefined) => (name && name !== 'unit' ? name : null)

/**
 * The unit each line is bought in. One of the line's set stands as named, under one name for what is charged and what is
 * handed out. Any other request takes the pack of a product sold only in packs (packOnlyUnit), else stays as it came.
 */
export async function boughtUnits(lines: UnitRequest[]): Promise<BoughtUnit[]> {
  if (!lines.length) return []
  const all = await queryMany<UnitRow>(
    `SELECT product_id::text, variant_id::text, sub_variant_id::text, unit, display_label, factor::text, dimension, is_base,
            min_qty::text, max_qty::text, qty_step::text
       FROM product_units WHERE product_id = ANY($1::uuid[])`,
    [[...new Set(lines.map(l => l.productId))]]
  )
  return lines.map(l => {
    const rows = (all ?? []).filter(r => r.unit && r.product_id === l.productId)
    const find = (name: string | null) => (name ? unitInForce(rows, l.variantId, l.subVariantId, name) : null)
    const own = find(named(l.buyUnit)) ?? find(named(l.buyMode))
    const row = own ?? packOnlyUnit(rows, l.variantId, l.subVariantId)
    const unit = toSellingUnit(row)
    if (!row || !unit) return { buyMode: l.buyMode || 'unit', buyUnit: l.buyUnit || null, unit: null, chosen: false }
    return {
      buyMode: unit.unit,
      buyUnit: unit.unit,
      unit: { ...unit, display_label: row.display_label ?? null, is_base: !!row.is_base },
      chosen: !own,
    }
  })
}

export const boughtUnit = async (line: UnitRequest): Promise<BoughtUnit> => (await boughtUnits([line]))[0]
