import type { TaxLine } from '@jeffi/gst'

// The tax rows of an order summary (TaxRows in components/shared/CheckoutTax), kept out of that browser file so pages
// drawn on the server can fill them.

export interface CheckoutTax {
  lines: TaxLine[]
  /** What the total rises by: 0 when the prices hold the tax. */
  added: number
  included: boolean
  /** Prices leave the tax out and it isn't known yet: the total is not final. */
  pending: boolean
}

/** The tax an order was charged, for TaxRows; null for an Indian order, whose tax is GST. */
export const orderTax = (lines: TaxLine[] | null | undefined, included: boolean | null | undefined): CheckoutTax | null =>
  lines ? { lines, added: 0, included: included !== false, pending: false } : null
