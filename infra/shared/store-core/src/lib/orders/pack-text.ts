import 'server-only'
import { getTranslator } from '@jeffi/i18n/load'
import { normUnit } from '@/lib/catalog/selling-unit'
import { queryMany } from '@/lib/shared/db'
import { orderItemFactorSql, orderItemUnitSql, unitConversion } from './unit-conversion'

/** An order line's selling unit and the pieces one of it holds. */
export interface PackLine {
  quantity: number | string
  unit?: string | null
  factor?: number | string | null
}

/**
 * A line sold in packs, in words. Null for single pieces, weights and lengths. The words are those of the panel's
 * selling units, in the reader's language.
 */
export async function packWords(locale: string, number: (n: number) => string) {
  const t = await getTranslator(locale, 'admin.commerce.unitWords.counted')
  const counted = (n: number, unit: string) => {
    const key = normUnit(unit)
    return key !== 'other' && t.has(key) ? t(key, { count: n, quantity: number(n) }) : `${number(n)} ${unit}`
  }
  const inPacks = (line: PackLine) => unitConversion(line.quantity, line.unit, line.factor) !== null
  const pieces = (line: PackLine): string | null => (inPacks(line) ? counted(Number((Number(line.quantity) * Number(line.factor)).toFixed(4)), 'pc') : null)
  return {
    /** "4 packs" */
    amount: (line: PackLine): string | null => (inPacks(line) ? counted(Number(line.quantity), line.unit!) : null),
    /** "80 pieces" */
    pieces,
    /** "4 packs × 20 pieces = 80 pieces" */
    sum(line: PackLine): string | null {
      const total = pieces(line)
      if (!total) return null
      const packs = counted(Number(line.quantity), line.unit!)
      return Number(line.quantity) === 1 ? `${packs} = ${total}` : `${packs} × ${counted(Number(line.factor), 'pc')} = ${total}`
    },
  }
}

/** The order's lines as kept, each with `sell_unit` and `sell_unit_factor` (worked out for older orders); `given` where they can't be read. */
export async function linesWithPacks<T extends Record<string, any>>(orderId: string | null | undefined, given: T[]): Promise<T[]> {
  if (!orderId) return given
  const rows = await queryMany<any>(
    `SELECT oi.*, ${orderItemUnitSql('oi')} AS sell_unit, ${orderItemFactorSql('oi')} AS sell_unit_factor
       FROM order_items oi WHERE oi.order_id = $1 ORDER BY oi.created_at, oi.id`,
    [orderId]
  ).catch(() => null)
  return rows?.length ? rows : given
}

export const packOf = (line: any): PackLine => ({
  quantity: line.quantity,
  unit: line.sell_unit ?? line.sold_unit,
  factor: line.sell_unit_factor ?? line.sold_unit_factor,
})
