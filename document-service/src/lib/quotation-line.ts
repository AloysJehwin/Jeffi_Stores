import type { QuotationItem } from './quotation-pdf'

/** The price of the unit a line is sold in: a rate is stored per piece, a pack's factor beside it. */
export const soldUnitRate = (perPiece: unknown, factor: unknown): number => (Number(perPiece) || 0) * Math.max(Number(factor) || 1, 1)

/** What a quotation prints of one of its quotation_items rows. */
export const quotationPaperLine = (i: any): QuotationItem => ({
  description: i.description,
  hsn_code: i.hsn_code,
  gst_rate: Number(i.gst_rate),
  quantity: Number(i.quantity),
  unit: i.unit,
  rate: soldUnitRate(i.rate, i.sold_unit_factor),
  discount_pct: Number(i.discount_pct),
  amount: Number(i.amount),
})
