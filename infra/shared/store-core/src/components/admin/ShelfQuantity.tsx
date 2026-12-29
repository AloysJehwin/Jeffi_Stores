'use client'

import { useTranslations } from 'next-intl'
import { useUnitWords } from '@/hooks/useUnitWords'
import type { ProductUnitRow } from '@/lib/catalog/option-units'
import { round3 } from '@/lib/shared/number-display'

/** What a shelf row knows of its line's default unit. */
export interface ShelfUnitFields {
  unit_name?: string | null
  unit_label?: string | null
  unit_factor?: number | string | null
  unit_dimension?: string | null
  unit_meta?: Record<string, any> | null
}

const PIECE: ProductUnitRow = { unit: 'pc', factor: 1, dimension: 'count' }
const MEASURED = ['length', 'area', 'volume', 'weight']

/** The line's default unit as the product page reads it; a piece when it has none. */
export function shelfUnit(r: ShelfUnitFields): ProductUnitRow {
  const unit = (r.unit_name || r.unit_label || '').trim()
  if (!unit) return PIECE
  return {
    unit,
    factor: Number(r.unit_factor) || 1,
    dimension: r.unit_dimension || 'count',
    display_label: r.unit_label ?? null,
    conversion_meta: r.unit_meta ?? null,
  }
}

export const isMeasured = (u: ProductUnitRow) => MEASURED.includes(u.dimension ?? '')

/**
 * Shelf quantities in the product page's words. Stock is kept in pieces, or in the amount itself for metres, kilos and
 * the like; it is shown and typed that way, with the packs it makes beside it.
 */
export function useShelfAmounts() {
  const t = useTranslations('admin.commerce')
  const words = useUnitWords()
  const short = (u: ProductUnitRow, q: number) => words.amount(round3(q), isMeasured(u) ? u : PIECE)
  return {
    /** "5 pieces", "2.5 kg". */
    short,
    /** "240 pieces = 24 boxes", "5 pieces (less than 1 box)", "2.5 kg". */
    full: (u: ProductUnitRow, q: number) => (q > 0 && words.stock(u, round3(q))) || short(u, q),
    /** Beside a typed number: "= 2 boxes and 5 pieces". */
    hint: (u: ProductUnitRow, q: number) => (isMeasured(u) || !(q > 0) ? null : words.packs(u, q)),
    /** The word after an input box. */
    unitOf: (u: ProductUnitRow) => (isMeasured(u) ? u.display_label || u.unit : t('shelvingParts.placement.pieces')),
    step: (u: ProductUnitRow) => (isMeasured(u) ? 0.001 : 1),
    /** A typed amount: whole pieces, a measure to three decimals. NaN otherwise. */
    parse: (u: ProductUnitRow, raw: string) => {
      const n = raw.trim() === '' ? NaN : Number(raw)
      if (!Number.isFinite(n)) return NaN
      return isMeasured(u) ? round3(n) : Number.isInteger(n) ? n : NaN
    },
  }
}

/** Under a shelf row: what all shelves hold of the line's stock, and what is not placed yet. */
export function ShelfPlacement({ unit, stock, shelved }: { unit: ProductUnitRow; stock: number; shelved: number }) {
  const t = useTranslations('admin.commerce')
  const a = useShelfAmounts()
  const left = round3(stock - shelved)
  if (left < 0)
    return (
      <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
        {t('shelvingParts.placement.overStock', { amount: a.short(unit, -left) })}
      </p>
    )
  return (
    <p className="mt-1 text-xs text-foreground-muted">
      {t('shelvingParts.placement.placed', { shelved: a.short(unit, shelved), stock: a.short(unit, stock) })}
      {left > 0 && ` · ${t('shelvingParts.placement.notPlaced', { amount: a.short(unit, left) })}`}
    </p>
  )
}
