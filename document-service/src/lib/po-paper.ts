import { normUnit, type UnitWords } from '@jeffi/api-contracts'
import { roundStoreMoney, unitIn } from './doc-region'

// What the purchase order's page, PDF and mails work out alike from its saved lines.

const num = (v: unknown) => Number(v) || 0

const SEPARATORS = [' — ', ' / ', ' (']
const holds = (name: string, option: string) =>
  SEPARATORS.some(before => name.endsWith(before + option) || [...SEPARATORS, ')'].some(after => name.includes(before + option + after)))

export interface PoNames {
  product_name?: string | null
  variant_name?: string | null
  sub_variant_name?: string | null
}

/** The line's name with its variant, once: the name saved from the form ("Mug — Blue") holds it already. */
export function poLineName({ product_name, variant_name, sub_variant_name }: PoNames): string {
  const name = product_name ?? ''
  return [name, ...[variant_name, sub_variant_name].filter((o): o is string => !!o && !holds(name, o))].join(' / ')
}

/** The line for a page that writes "name / variant": without the variant where the saved name holds it. */
export const variantOnce = <T extends PoNames>(line: T): T =>
  line.variant_name && holds(line.product_name ?? '', line.variant_name) ? { ...line, variant_name: null } : line

export interface PoUnits {
  quantity: unknown
  purchase_unit?: string | null
  purchase_unit_factor?: unknown
  /** The product's default unit: how many pieces it holds, and what it measures (count, weight, length…). */
  base_unit?: string | null
  base_unit_factor?: unknown
  base_unit_dimension?: string | null
  sell_unit?: string | null
  sell_unit_label?: string | null
  sell_unit_factor?: unknown
}

/** What a line counts in. Its quantity is kept in pieces, so a unit of several (a box of 10) never names it. `units` as
 *  for unitIn; a paper with them has one word for pieces, its own (`pieces`), however the product's unit writes them. */
export function poLineUnits(item: PoUnits, pieces: string, units?: UnitWords | null) {
  const word = (unit: string) => (units && normUnit(unit) === 'pc' ? pieces : unitIn(unit, units))
  const counts = !item.base_unit_dimension || item.base_unit_dimension === 'count'
  const holdsMany = counts && (num(item.base_unit_factor) || 1) !== 1
  const piece = !item.base_unit || holdsMany ? pieces : word(item.base_unit)
  const packed = num(item.purchase_unit_factor) || 1
  const quantity = num(item.quantity)
  const sell = item.sell_unit
    ? { unit: word(item.sell_unit_label || item.sell_unit), factor: num(item.sell_unit_factor) || 1 }
    : { unit: item.base_unit ? word(item.base_unit) : pieces, factor: holdsMany ? num(item.base_unit_factor) : 1 }
  return {
    piece,
    packed,
    purchase: { quantity: quantity / packed, unit: item.purchase_unit ? word(item.purchase_unit) : piece },
    selling: { quantity: quantity / sell.factor, unit: sell.unit },
  }
}

/** "2 carton (1 carton = 50 pcs)" for a line ordered in packs, else ''. */
export const poPackNote = ({ piece, packed, purchase }: ReturnType<typeof poLineUnits>, fmt: (n: number) => string): string =>
  packed > 1 ? `${fmt(purchase.quantity)} ${purchase.unit} (1 ${purchase.unit} = ${fmt(packed)} ${piece})` : ''

const registeredIn = (gstin: unknown) => /^(\d{2})[A-Z]/.exec(String(gstin ?? '').trim().toUpperCase())?.[1]

/** IGST: the supplier is registered in another state. Unknown on either side counts as the store's own, as on the form. */
export function poInterState(supplierGstin: unknown, own: { gstin?: unknown; stateCode?: unknown }): boolean {
  const theirs = registeredIn(supplierGstin)
  const ours = registeredIn(own.gstin) ?? /^\d{1,2}$/.exec(String(own.stateCode ?? '').trim())?.[0].padStart(2, '0')
  return !!theirs && !!ours && theirs !== ours
}

export interface PoAmounts {
  quantity: unknown
  unit_cost: unknown
  tax_rate?: unknown
  /** The line's saved total; it holds the tax, which the unit cost never does. */
  total_cost?: unknown
}

/** A line's amount without tax. */
export const poLineNet = (i: PoAmounts) =>
  num(i.total_cost) ? num(i.total_cost) / (1 + num(i.tax_rate) / 100) : num(i.quantity) * num(i.unit_cost)

/** The rows between the lines and the total: the net, the tax of each rate, what rounding leaves. */
export function poTotals(
  po: { subtotal?: unknown; total_amount?: unknown },
  items: PoAmounts[],
  how: { currency: string; gst: boolean; interState: boolean; taxAt: (rate: string) => string }
) {
  const round = (n: number) => roundStoreMoney(n, how.currency)
  const net = round(num(po.subtotal) || items.reduce((s, i) => s + poLineNet(i), 0))
  const byRate = new Map<number, number>()
  for (const i of items) {
    const rate = num(i.tax_rate)
    if (rate) byRate.set(rate, (byRate.get(rate) ?? 0) + (poLineNet(i) * rate) / 100)
  }
  const taxes = [...byRate].sort(([a], [b]) => a - b).flatMap(([rate, exact]): Array<[string, number]> => {
    const tax = round(exact)
    if (!how.gst) return [[how.taxAt(String(rate)), tax]]
    if (how.interState) return [[`IGST @ ${rate}%`, tax]]
    const half = round(tax / 2)
    return [[`CGST @ ${rate / 2}%`, half], [`SGST @ ${rate / 2}%`, round(tax - half)]]
  })
  const sum = taxes.reduce((s, [, tax]) => s + tax, net)
  const total = num(po.total_amount) || round(sum)
  return { net, taxes, roundOff: round(total - sum), total }
}
