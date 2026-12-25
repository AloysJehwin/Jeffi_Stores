import type { RenderDocumentRequest } from '@jeffi/api-contracts'
import { calculateGST, isInterState, getStateCode, round2 } from '@jeffi/gst'
import { INDIA_REGION } from '@jeffi/i18n'
import { documentGst } from './regime.js'
import { roundStoreMoney } from './lib/doc-region.js'

export interface LineTotals {
  description: string
  hsn: string | null
  quantity: number
  unit: string | null
  unit_price: number
  gst_rate: number
  /** Line discount plus its share of the document discount. */
  discount: number
  /** The line's own discount as given (`discount_pct` or the amount as a % of the line). */
  discount_pct: number
  taxable: number
  cgst: number
  sgst: number
  igst: number
  total: number
}
export interface ChargeTotals { label: string; hsn: string | null; amount: number; gst_rate: number; taxable: number; tax: number; total: number }
export interface Totals {
  subtotal: number
  /** Line discounts. */
  line_discount: number
  /** The document-level discount and its label. */
  doc_discount: number
  doc_discount_label: string | null
  discount: number
  charges: ChargeTotals[]
  charges_total: number
  taxable: number
  cgst: number
  sgst: number
  igst: number
  round_off: number
  total: number
  amount_paid: number
  balance_due: number
  is_igst: boolean
  lines: LineTotals[]
}

/** GST on an amount; inter-state (another state, or a buyer abroad) → IGST, else CGST+SGST. `r` rounds at the currency's minor unit. */
function tax(amount: number, rate: number, inclusive: boolean, igst: boolean, r: (n: number) => number) {
  const t = r(inclusive ? calculateGST(amount, rate, igst).totalTax : (amount * rate) / 100)
  const taxable = inclusive ? r(amount - t) : amount
  const half = r(t / 2)
  return { taxable, tax: t, cgst: igst ? 0 : half, sgst: igst ? 0 : r(t - half), igst: igst ? t : 0, total: r(taxable + t) }
}

export function computeTotals(req: RenderDocumentRequest): Totals {
  // Outside Indian GST every rate reads 0: the price is the price.
  const gst = documentGst(req)
  const rate = (r: number) => (gst ? r : 0)
  const sellerCode = req.seller.state ? getStateCode(req.seller.state) : (req.seller.gstin?.slice(0, 2) ?? '')
  const abroad = (req.buyer.country ?? INDIA_REGION.country) !== INDIA_REGION.country
  const igst = gst && (abroad || (!!req.buyer.state && !!sellerCode && isInterState(req.buyer.state, sellerCode)))
  const inclusive = req.prices_include_gst
  // Amounts at the currency's minor unit (whole yen in JPY); INR keeps round2.
  const r = (n: number) => roundStoreMoney(n, req.currency)

  const gross = req.items.map(it => r(it.unit_price * it.quantity))
  const own = req.items.map((it, i) => it.discount_pct != null ? r((gross[i] * it.discount_pct) / 100) : Math.min(it.discount, gross[i]))
  const net = gross.map((g, i) => r(g - own[i]))
  const netSum = r(net.reduce((a, n) => a + n, 0))

  // Document discount spread by each line's share; the last line takes the rounding remainder.
  const d = req.discount
  const docDiscount = d ? Math.min(netSum, r(d.amount ?? (netSum * (d.percent ?? 0)) / 100)) : 0
  const share = net.map(n => (netSum > 0 ? r((docDiscount * n) / netSum) : 0))
  if (share.length) share[share.length - 1] = r(docDiscount - share.slice(0, -1).reduce((a, n) => a + n, 0))

  const lines: LineTotals[] = req.items.map((it, i) => {
    const t = tax(r(net[i] - share[i]), rate(it.gst_rate), inclusive, igst, r)
    return {
      description: it.description, hsn: it.hsn ?? null, quantity: it.quantity, unit: it.unit ?? null,
      unit_price: it.unit_price, gst_rate: rate(it.gst_rate),
      discount: r(own[i] + share[i]),
      discount_pct: it.discount_pct ?? (gross[i] > 0 ? round2((own[i] / gross[i]) * 100) : 0), // a percentage, not money
      taxable: t.taxable, cgst: t.cgst, sgst: t.sgst, igst: t.igst, total: t.total,
    }
  })
  const charges: ChargeTotals[] = (req.charges ?? []).map(c => {
    const t = tax(c.amount, rate(c.gst_rate), inclusive, igst, r)
    return { label: c.label, hsn: c.hsn ?? null, amount: c.amount, gst_rate: rate(c.gst_rate), taxable: t.taxable, tax: t.tax, total: t.total }
  })

  const add = (xs: number[]) => r(xs.reduce((a, n) => a + n, 0))
  const lineTax = (k: 'cgst' | 'sgst' | 'igst') => add(lines.map(l => l[k]))
  const chargeTax = add(charges.map(c => c.tax))
  const half = r(chargeTax / 2)
  const exact = r(add(lines.map(l => l.total)) + add(charges.map(c => c.total)))
  const total = req.round_off ? Math.round(exact) : exact
  const lineDiscount = add(own)
  const paid = r(Math.min(req.amount_paid ?? 0, total))
  return {
    subtotal: add(gross),
    line_discount: lineDiscount,
    doc_discount: docDiscount,
    doc_discount_label: d ? (d.label || (d.percent != null ? `Discount (${d.percent}%)` : 'Discount')) : null,
    discount: r(lineDiscount + docDiscount),
    charges,
    charges_total: add(charges.map(c => c.amount)),
    taxable: r(add(lines.map(l => l.taxable)) + add(charges.map(c => c.taxable))),
    cgst: r(lineTax('cgst') + (igst ? 0 : half)),
    sgst: r(lineTax('sgst') + (igst ? 0 : r(chargeTax - half))),
    igst: r(lineTax('igst') + (igst ? chargeTax : 0)),
    round_off: r(total - exact),
    total,
    amount_paid: paid,
    balance_due: r(total - paid),
    is_igst: igst,
    lines,
  }
}
