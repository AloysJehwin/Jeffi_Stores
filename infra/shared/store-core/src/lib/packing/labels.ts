import { unitConversion } from '@/lib/orders/unit-conversion'
import type { ItemLabelData } from '@/lib/documents/label-content'
import type { PackItem } from './types'

// Order-line labels for the bench (client-safe; the PDF is drawn by lib/documents/label-pdf).

export type ItemLabelMode = 'line' | 'unit'

/** Most labels one line prints one per unit. */
export const MAX_UNIT_LABELS = 200

const PIECES = new Set(['', 'unit', 'pc', 'pcs', 'piece', 'pieces', 'nos', 'no'])
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, '').replace(/\.$/, ''))

/** The line's selling unit for a label: "PCS" for plain pieces. */
export function unitName(unit: string | null | undefined): string {
  const u = (unit ?? '').trim().toLowerCase()
  return PIECES.has(u) ? 'PCS' : u.toUpperCase()
}

/** "10 PCS", "2 SET". */
export function quantityText(qty: number, unit: string | null | undefined): string {
  return `${fmt(qty)} ${unitName(unit)}`
}

/** Labels a line prints: one, or one per whole unit (capped). */
export function labelCount(item: Pick<PackItem, 'qty'>, mode: ItemLabelMode): number {
  if (mode === 'line' || !Number.isInteger(item.qty) || item.qty < 1) return 1
  return Math.min(item.qty, MAX_UNIT_LABELS)
}

export function itemLabels(items: PackItem[], orderNumber: string, mode: ItemLabelMode): ItemLabelData[] {
  return items.flatMap(it => {
    const n = labelCount(it, mode)
    const base = { productName: it.name, variantName: it.variantName, sku: it.sku, orderNumber }
    if (n === 1) {
      const c = unitConversion(it.qty, it.unit, it.unitFactor)
      return [{ ...base, quantity: quantityText(it.qty, it.unit), conversion: c ? `${c.perUnit} (${c.total})` : null }]
    }
    const conversion = unitConversion(1, it.unit, it.unitFactor)?.perUnit ?? null
    return Array.from({ length: n }, (_, k) => ({ ...base, quantity: quantityText(1, it.unit), conversion, unitOf: `${k + 1}/${n}` }))
  })
}
