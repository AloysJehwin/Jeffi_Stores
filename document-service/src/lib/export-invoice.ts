import { EXPORT_PLACE_OF_SUPPLY, calculateGST, isExportType, round2, type ExportType } from '@jeffi/gst'
import type { InvoiceOrder, InvoiceOrderItem } from './invoice-pdf'
import type { DocText } from './doc-text'
import { amountFormat, columnDay } from './doc-region'
import { countryName } from './address-lines'

// What an Indian store's invoice says of a sale abroad beyond one at home (rule 46 of the CGST Rules), on the PDF and the
// buyer's page alike. orders.export_type makes it one.

export interface InvoiceExport {
  type: ExportType
  lut_no: string | null
  /** Code of the country the goods go to. */
  country: string | null
  port_code: string | null
  shipping_bill_no: string | null
  shipping_bill_date: string | null
  /** What the buyer pays, in their currency; `rate` is the store's currency for one unit of it. */
  foreign: { currency: string; total: number; rate: number } | null
}

/** Of an order's row, its delivery address joined as columns. */
export function invoiceExportOf(o: any): InvoiceExport | null {
  if (!isExportType(o.export_type)) return null
  const [total, rate] = [Number(o.foreign_total), Number(o.exchange_rate)]
  return {
    type: o.export_type,
    lut_no: o.export_lut_no || null,
    country: o.country_code || null,
    port_code: o.export_port_code || null,
    shipping_bill_no: o.export_shipping_bill_no || null,
    shipping_bill_date: o.export_shipping_bill_date ? columnDay(o.export_shipping_bill_date) : null,
    foreign: o.foreign_currency && total > 0 && rate > 0 ? { currency: o.foreign_currency, total, rate } : null,
  }
}

/** Its particulars, one string each; `day` prints a date as the paper does. */
export function exportParticulars(e: InvoiceExport, text: DocText, day: (d: string) => string): string[] {
  const bill = [e.shipping_bill_no, e.shipping_bill_date && day(e.shipping_bill_date), e.port_code].filter(Boolean).join(', ')
  return [
    `${text.both('tally.placeOfSupply')}: ${EXPORT_PLACE_OF_SUPPLY}`,
    e.country && `${text.both('tally.export.country')}: ${countryName(e.country)}`,
    e.type === 'lut' && e.lut_no && `${text.t('tally.export.lutNo')}: ${e.lut_no}`,
    bill && `${text.t('tally.export.shippingBill')}: ${bill}`,
  ].filter((s): s is string => !!s)
}

/** What the buyer pays in their own currency, and the rate; null when that is the store's. */
export const exportValue = ({ foreign: f }: InvoiceExport, text: DocText, storeCurrency: string): string | null =>
  f && `${text.t('tally.export.foreignValue')}: ${f.currency} ${amountFormat(f.currency)(f.total)} (1 ${f.currency} = ${Number(f.rate.toFixed(4))} ${storeCurrency})`

/** How it adds up: its lines carry their share of the delivery charge (or of a discount), which is taxed with them. The
 *  paper shows each at its own taxable value and the charge beside them, `rest`: below zero it is a discount. */
export function exportAmounts(order: InvoiceOrder, items: InvoiceOrderItem[]): { lines: number[]; own: number; rest: number } {
  const lines = items.map(i => calculateGST(i.total_price, i.gst_rate, true).taxableAmount)
  // Lines whose product isn't known are in the total, not on the paper.
  const unlisted = order.total_amount - order.shipping_amount + order.discount_amount - items.reduce((s, i) => s + i.total_price, 0)
  const own = round2(lines.reduce((s, l) => s + l, 0) + unlisted)
  return { lines, own, rest: round2(order.taxable_amount - own) }
}
