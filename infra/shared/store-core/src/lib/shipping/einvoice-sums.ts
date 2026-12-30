import { round2 } from '@/lib/catalog/gst'
import { countedQuantity } from '@/lib/gst/line-quantity'
import type { GstItem } from '@/lib/gst/returns'
import type { EInvoiceItem } from './einvoice'

// The e-invoice's amounts as the portal adds them up (its rules 2182 to 2235,
// https://einvoice6.gst.gov.in/content/validation-rules/). A line has no tax and no other charge in its price; delivery,
// the cash fee and a discount on the whole order stand beside the lines.

const n = (v: unknown) => Number(v) || 0
const paise = (v: unknown) => Math.round(n(v) * 100)

export function einvoiceLine(line: GstItem, index: number): EInvoiceItem {
  // The portal refuses a line whose CGST and SGST differ (2227); on ours they can be a paisa apart.
  const half = Math.round((paise(line.cgst_amount) + paise(line.sgst_amount)) / 2) / 100
  const igst = n(line.igst_amount)
  // A line saved without tax columns has its price alone.
  const taxable = n(line.taxable_amount) || n(line.total_price)
  // hsn_code carries a service's SAC.
  const service = !!line.service || line.uqc === 'NA'
  // As in the HSN summary of GSTR-1: a pack is told in pieces, whether its order kept the price of a pack or of a piece.
  const qty = Math.round(countedQuantity(line) * 1000) / 1000 || 1
  let unitPrice = Math.round((taxable / qty) * 1000) / 1000
  let totalAmount = taxable
  // Over thousands of pieces a price of three places misses the amount by rupees: rounded up, less the difference.
  if (Math.abs(unitPrice * qty - taxable) > 1) {
    unitPrice = Math.ceil((taxable / qty) * 1000) / 1000
    totalAmount = round2(unitPrice * qty)
  }
  return {
    slNo: String(index + 1),
    productDesc: line.product_name,
    isService: service ? 'Y' : 'N',
    hsnCode: line.hsn_code || '9999',
    qty,
    unit: service ? 'OTH' : (line.uqc || 'NOS').toUpperCase(),
    unitPrice,
    totalAmount,
    discount: round2(totalAmount - taxable),
    assAmt: taxable,
    gstRate: n(line.gst_rate ?? 18),
    igstAmt: igst,
    cgstAmt: half,
    sgstAmt: half,
    totalItemVal: round2(taxable + 2 * half + igst),
  }
}

/** The document's sums: the lines', what the order adds to them or takes off, and the paise left over as its rounding. */
export function einvoiceTotals(items: EInvoiceItem[], order: { total: number; charges: number; discounts: number }) {
  const sum = (key: 'assAmt' | 'cgstAmt' | 'sgstAmt' | 'igstAmt' | 'totalItemVal') => round2(items.reduce((s, i) => s + i[key], 0))
  const rest = round2(order.total - sum('totalItemVal') - order.charges + order.discounts)
  // A rest of a rupee or more, which the order has no name for, goes by its sign.
  const unnamed = Math.abs(rest) < 1 ? 0 : rest
  return {
    assVal: sum('assAmt'),
    cgstVal: sum('cgstAmt'),
    sgstVal: sum('sgstAmt'),
    igstVal: sum('igstAmt'),
    othChrg: round2(order.charges + Math.max(0, unnamed)),
    discount: round2(order.discounts + Math.max(0, -unnamed)),
    rndOffAmt: unnamed ? 0 : rest,
    totalInvVal: order.total,
  }
}
