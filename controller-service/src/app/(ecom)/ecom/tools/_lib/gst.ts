import { toPaise, toRupees } from './money'

// Slabs after the September 2025 rationalisation. The rate on any product follows its HSN or SAC code.
export const GST_SLABS = [0, 0.25, 3, 5, 18, 40] as const

export type GstMode = 'add' | 'remove'
export interface GstSplit { base: number; tax: number; total: number; cgst: number; sgst: number; igst: number }

/** Splits tax in paise: IGST for another state, otherwise CGST and SGST halves that add back to the tax. */
export function splitTaxPaise(taxP: number, interstate: boolean) {
  if (interstate) return { cgst: 0, sgst: 0, igst: taxP }
  const cgst = Math.floor(taxP / 2)
  return { cgst, sgst: taxP - cgst, igst: 0 }
}

/** GST on a price, or out of a GST-inclusive price; null when the amount or rate is not usable. */
export function calcGst({ amount, rate, mode, interstate }: { amount: number; rate: number; mode: GstMode; interstate: boolean }): GstSplit | null {
  if (!Number.isFinite(amount) || amount < 0 || !Number.isFinite(rate) || rate < 0 || rate > 100) return null
  const given = toPaise(amount)
  const baseP = mode === 'add' ? given : Math.round((given * 100) / (100 + rate))
  const taxP = mode === 'add' ? Math.round((given * rate) / 100) : given - baseP
  const parts = splitTaxPaise(taxP, interstate)
  return {
    base: toRupees(baseP),
    tax: toRupees(taxP),
    total: toRupees(baseP + taxP),
    cgst: toRupees(parts.cgst),
    sgst: toRupees(parts.sgst),
    igst: toRupees(parts.igst),
  }
}
